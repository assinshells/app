#!/bin/sh
# Резервні копії PostgreSQL. POSIX sh: працює в postgres:16-alpine.
#
#   backup.sh            цикл: копія кожні BACKUP_INTERVAL_HOURS
#   backup.sh once       одна копія зараз
#   backup.sh verify     відновити найсвіжішу копію в тимчасову БД і перевірити
#   backup.sh restore ФАЙЛ НОВА_БД   відновити копію в НОВУ базу
#   backup.sh check      healthcheck: чи є свіжа копія
#
# Підключення — стандартні PGHOST, PGUSER, PGPASSWORD, PGDATABASE.
set -eu
# У копіях — хеші паролів і особисті повідомлення.
umask 077

DIR="${BACKUP_DIR:-/backups}"
INTERVAL_HOURS="${BACKUP_INTERVAL_HOURS:-24}"
KEEP_DAYS="${BACKUP_KEEP_DAYS:-14}"

log() { echo "$(date -u '+%Y-%m-%d %H:%M:%S') backup: $*"; }
latest() { ls -1 "$DIR"/db-*.dump 2>/dev/null | tail -n 1; }

once() {
  mkdir -p "$DIR"
  file="$DIR/db-$(date -u +%Y%m%d-%H%M%S).dump"
  # Спочатку в .part: обірвана копія не повинна виглядати як готова.
  if ! pg_dump --format=custom --file="$file.part" || ! pg_restore --list "$file.part" >/dev/null; then
    rm -f "$file.part"
    log "ПОМИЛКА: копію не створено"
    return 1
  fi
  mv "$file.part" "$file"
  log "створено $file ($(wc -c <"$file") байтів)"
  # Старі видаляються лише після успішної копії, найсвіжіша — ніколи.
  find "$DIR" -name 'db-*.dump' -mtime +"$KEEP_DAYS" ! -path "$(latest)" -exec rm -f {} +
}

restore() {
  [ -f "$1" ] || { log "немає файлу $1"; return 1; }
  # createdb впаде, якщо база вже є: наявні дані не перезаписуються.
  createdb "$2"
  pg_restore --exit-on-error --no-owner --dbname="$2" "$1"
  log "відновлено $1 у базу $2"
}

verify() {
  file="$(latest)"
  [ -n "$file" ] || { log "ПОМИЛКА: копій немає"; return 1; }
  db="restore_check_$$"
  status=0
  # set -e не діє всередині "||", тому кроки зчеплені через &&.
  { restore "$file" "$db" &&
    psql -X -v ON_ERROR_STOP=1 -d "$db" -Atc \
      "SELECT 'міграцій: ' || (SELECT count(*) FROM schema_migrations) || ', користувачів: ' || (SELECT count(*) FROM users)"
  } || status=1
  dropdb --if-exists "$db"
  if [ "$status" -eq 0 ]; then log "перевірка пройдена: $file"; else log "ПОМИЛКА: $file не відновлюється"; fi
  return "$status"
}

check() {
  # Свіжа = не старша за інтервал плюс година запасу.
  [ -n "$(find "$DIR" -name 'db-*.dump' -mmin -$((INTERVAL_HOURS * 60 + 60)) 2>/dev/null)" ]
}

loop() {
  trap 'exit 0' TERM INT
  while :; do
    if once; then pause=$((INTERVAL_HOURS * 3600)); else pause=300; fi
    # sleep у фоні, щоб зупинка контейнера не чекала його закінчення.
    sleep "$pause" &
    wait $!
  done
}

case "${1:-loop}" in
  loop) loop ;;
  once) once ;;
  verify) verify ;;
  restore) restore "${2:?файл копії}" "${3:?назва нової бази}" ;;
  check) check ;;
  *) echo "невідома команда: $1" >&2; exit 2 ;;
esac
