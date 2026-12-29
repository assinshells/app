// Чисті правила модерації (без БД — щоб тестувати окремо).
export const PRISON_ROOM = "bespredel";
export const BAN_MINUTES = 10;

const RANK = { user: 0, moderator: 1, admin: 2, superadmin: 3 };
const rank = (role) => RANK[role] ?? 0;

export const canBan = (actor, target) => rank(actor) >= 1 && rank(actor) > rank(target);
export const canPermaBan = (actor, target) => rank(actor) >= 2 && rank(actor) > rank(target);
export const canSetRole = (actor, target, next) =>
  ["user", "moderator", "admin"].includes(next) &&
  canPermaBan(actor, target) &&
  rank(actor) > rank(next);

/** rows: [{ room, until: Date, permanent }] -> { confinedUntil: ms|null, rooms: [] } */
export function toLocks(rows, now = Date.now()) {
  const active = rows.map((r) => +new Date(r.until)).filter((t) => t > now);
  return {
    confinedUntil: active.length ? Math.max(...active) : null,
    rooms: rows.filter((r) => r.permanent).map((r) => r.room),
  };
}

export function lockFor(locks, room, now = Date.now()) {
  if (room === PRISON_ROOM) return null;
  const permanent = locks.rooms.includes(room);
  const until = locks.confinedUntil > now ? locks.confinedUntil : null;
  return permanent || until ? { room, permanent, until } : null;
}
