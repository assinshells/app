import { safeOn } from "./safeOn.js";
import { RoomPresence } from "./presence.js";
import { broadcastRoomUsers, broadcastRoomsState } from "./broadcast.js";
import { UserRepository } from "../repositories/user.repository.js";
import { RoomBanRepository } from "../repositories/roomBan.repository.js";
import { dmChannel } from "../constants/chat.constants.js";
import { Toxicity } from "../services/toxicity.js";
import * as rules from "../services/moderation.rules.js";

export const getLocks = async (userId) =>
  rules.toLocks(await RoomBanRepository.listByUser(userId));

/**
 * Прибирає всі сокети користувача із заборонених кімнат (на всіх інстансах).
 * Перехід у «Бєспрєдєл» клієнт робить звичайним room:join; навіть якщо не
 * зробить — повідомлень закритої кімнати він уже не отримує.
 */
export async function evict(io, userId, locks) {
  for (const s of await io.in(dmChannel(userId)).fetchSockets()) {
    const room = await RoomPresence.getSocketRoom(s.id);
    if (!room || !rules.lockFor(locks, room)) continue;
    s.leave(room);
    await RoomPresence.leave(room, s.id);
    await broadcastRoomUsers(io, room);
  }
  await broadcastRoomsState(io);
}

export function registerModerationSocket(io, socket) {
  // Роль щоразу читається з БД: її могли змінити після підключення.
  const on = (event, handler) =>
    safeOn(socket, event, async (payload, ack) => {
      const reply = typeof ack === "function" ? ack : () => {};
      const fail = (message) => reply({ success: false, message });
      const actor = await UserRepository.findById(socket.data.userId);
      const target =
        typeof payload?.login === "string" && (await UserRepository.findByLogin(payload.login));
      if (!actor || !target) return fail("Користувача не знайдено");
      if (actor.id === target.id) return fail("Не можна застосувати до себе");
      await handler({ actor, target, payload, reply, fail });
    });

  on("mod:ban", async ({ actor, target, payload, reply, fail }) => {
    const permanent = payload.permanent === true;
    const allowed = permanent ? rules.canPermaBan : rules.canBan;
    if (!allowed(actor.role, target.role)) return fail("Недостатньо прав");

    const room = await RoomPresence.getSocketRoom(socket.id);
    if (!room) return fail("Спочатку зайдіть у кімнату");
    if (permanent && room === rules.PRISON_ROOM) return fail("«Бєспрєдєл» не можна закрити");

    const users = await RoomPresence.listUsers(room);
    if (!users.some((u) => u.id === target.id)) return fail("Користувача немає в цій кімнаті");

    await RoomBanRepository.add({
      userId: target.id,
      room,
      minutes: rules.BAN_MINUTES,
      permanent,
      issuedBy: actor.id,
    });
    // Модератор забанив сам — лічильник попереджень починається з нуля.
    await Toxicity.resetStrikes(target.id);
    const locks = await getLocks(target.id);
    await evict(io, target.id, locks);
    io.to(dmChannel(target.id)).emit("mod:locks", { locks, banned: { room, permanent } });
    reply({ success: true, message: `${target.login}: ${permanent ? "+бан" : "бан"} видано` });
  });

  on("mod:unban", async ({ actor, target, reply, fail }) => {
    if (!rules.canBan(actor.role, target.role)) return fail("Недостатньо прав");
    await RoomBanRepository.lift(target.id, rules.canPermaBan(actor.role, target.role));
    const locks = await getLocks(target.id);
    io.to(dmChannel(target.id)).emit("mod:locks", { locks });
    const left = locks.rooms.length ? " (+бан може зняти лише адмін)" : "";
    reply({ success: true, message: `${target.login}: обмеження знято${left}` });
  });

  on("mod:role", async ({ actor, target, payload, reply, fail }) => {
    if (!rules.canSetRole(actor.role, target.role, payload.role)) return fail("Недостатньо прав");
    await UserRepository.updateRole(target.id, payload.role);
    io.to(dmChannel(target.id)).emit("mod:role", { role: payload.role });
    reply({ success: true, message: `${target.login}: роль «${payload.role}»` });
  });
}
