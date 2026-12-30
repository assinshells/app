import { PRISON_ROOM } from "../../rooms/domain/roomPolicy.js";
import { BAN_MINUTES, canBan, canPermaBan, canSetRole } from "../domain/moderationPolicy.js";

const ok = (message) => ({ success: true, message });
const fail = (message) => ({ success: false, message });

/**
 * Ручна модерація: бан, зняття, роль. Транспорт передає notifier —
 * { evict(userId, locks), locksChanged(userId, data), roleChanged(userId, role) }.
 */
export function createModeration({ users, bans, presence, access, strikes }) {
  // Роль щоразу читається з БД: її могли змінити після підключення.
  async function withParties(actorId, login, action) {
    const actor = await users.findById(actorId);
    const target = typeof login === "string" && (await users.findByLogin(login));
    if (!actor || !target) return fail("Користувача не знайдено");
    if (actor.id === target.id) return fail("Не можна застосувати до себе");
    return action(actor, target);
  }

  return {
    ban: ({ actorId, login, permanent, socketId }, notifier) =>
      withParties(actorId, login, async (actor, target) => {
        const allowed = permanent ? canPermaBan : canBan;
        if (!allowed(actor.role, target.role)) return fail("Недостатньо прав");

        const room = await presence.getSocketRoom(socketId);
        if (!room) return fail("Спочатку зайдіть у кімнату");
        if (permanent && room === PRISON_ROOM) return fail("«Бєспрєдєл» не можна закрити");

        const present = await presence.listUsers(room);
        if (!present.some((u) => u.id === target.id)) return fail("Користувача немає в цій кімнаті");

        await bans.add({ userId: target.id, room, minutes: BAN_MINUTES, permanent, issuedBy: actor.id });
        // Модератор забанив сам — лічильник попереджень починається з нуля.
        await strikes.resetStrikes(target.id);
        const locks = await access.locksOf(target.id);
        await notifier.evict(target.id, locks);
        notifier.locksChanged(target.id, { locks, banned: { room, permanent } });
        return ok(`${target.login}: ${permanent ? "+бан" : "бан"} видано`);
      }),

    unban: ({ actorId, login }, notifier) =>
      withParties(actorId, login, async (actor, target) => {
        if (!canBan(actor.role, target.role)) return fail("Недостатньо прав");
        await bans.lift(target.id, canPermaBan(actor.role, target.role));
        const locks = await access.locksOf(target.id);
        notifier.locksChanged(target.id, { locks });
        const left = locks.rooms.length ? " (+бан може зняти лише адмін)" : "";
        return ok(`${target.login}: обмеження знято${left}`);
      }),

    setRole: ({ actorId, login, role }, notifier) =>
      withParties(actorId, login, async (actor, target) => {
        if (!canSetRole(actor.role, target.role, role)) return fail("Недостатньо прав");
        await users.updateRole(target.id, role);
        notifier.roleChanged(target.id, role);
        return ok(`${target.login}: роль «${role}»`);
      }),
  };
}
