# Резервні копії PostgreSQL

Сервіс `backup` у `docker/prod/compose.yml` робить копію під час старту й далі
раз на `BACKUP_INTERVAL_HOURS` (24). Копії старші за `BACKUP_KEEP_DAYS` (14)
видаляються. Тека — `BACKUP_DIR` (за замовчуванням `docker/prod/backups`).

**Копія на тому самому сервері не рятує від втрати сервера.** Регулярно
копіюйте теку деінде. Файли містять хеші паролів та особисті повідомлення:
зберігайте їх зашифрованими. Redis не копіюється (сесії та присутність).

Усі команди виконуються з `docker/prod`.

```sh
docker compose exec backup sh /backup.sh once      # копія зараз (перед оновленням)
docker compose exec backup sh /backup.sh verify    # чи відновлюється найсвіжіша
docker compose logs backup
```

## Відновлення після аварії

```sh
docker compose stop backend
docker compose exec backup ls -1 /backups
docker compose exec backup sh /backup.sh restore /backups/db-ДАТА.dump restored
# стару базу не видаляємо, а перейменовуємо
docker compose exec backup psql -d template1 -c 'ALTER DATABASE postgre RENAME TO postgre_old'
docker compose exec backup psql -d template1 -c 'ALTER DATABASE restored RENAME TO postgre'
docker compose start backend
```

Якщо `POSTGRES_DB` інший за `postgre`, підставте свою назву.
