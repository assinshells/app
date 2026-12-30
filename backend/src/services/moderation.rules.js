// Чисті правила модерації (без БД — щоб тестувати окремо).
// Доступ до кімнат — у modules/rooms/domain/roomPolicy.js.
export { PRISON_ROOM, toLocks, lockFor } from "../modules/rooms/domain/roomPolicy.js";
export const BAN_MINUTES = 10;

const RANK = { user: 0, moderator: 1, admin: 2, superadmin: 3 };
const rank = (role) => RANK[role] ?? 0;

export const canBan = (actor, target) => rank(actor) >= 1 && rank(actor) > rank(target);
export const canPermaBan = (actor, target) => rank(actor) >= 2 && rank(actor) > rank(target);
export const canSetRole = (actor, target, next) =>
  ["user", "moderator", "admin"].includes(next) &&
  canPermaBan(actor, target) &&
  rank(actor) > rank(next);
