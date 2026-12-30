// Правила доступу до кімнат. Чисті функції: без Express, Redis і SQL.
import { DEFAULT_ROOM, isValidRoom } from "../../../constants/chat.constants.js";

export const PRISON_ROOM = "bespredel";

/** Порожня чи невідома назва означає кімнату за замовчуванням. */
export const resolveRoom = (requested) => (isValidRoom(requested) ? requested : DEFAULT_ROOM);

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

/** Куди насправді потрапить той, хто просить кімнату requested. */
export function admit(locks, requested, now = Date.now()) {
  const wanted = resolveRoom(requested);
  const blocked = lockFor(locks, wanted, now);
  return { room: blocked ? PRISON_ROOM : wanted, blocked };
}
