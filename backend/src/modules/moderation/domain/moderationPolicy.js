// Хто кого може карати. Чисті функції: без Express, Redis і SQL.
export const BAN_MINUTES = 10;

const RANK = { user: 0, moderator: 1, admin: 2, superadmin: 3 };
const rank = (role) => RANK[role] ?? 0;

export const canBan = (actor, target) => rank(actor) >= 1 && rank(actor) > rank(target);
export const canPermaBan = (actor, target) => rank(actor) >= 2 && rank(actor) > rank(target);
export const canSetRole = (actor, target, next) =>
  ["user", "moderator", "admin"].includes(next) &&
  canPermaBan(actor, target) &&
  rank(actor) > rank(next);

export const isStaff = (role) => (RANK[role] ?? 0) >= RANK.moderator;
export const isAdmin = (role) => (RANK[role] ?? 0) >= RANK.admin;
