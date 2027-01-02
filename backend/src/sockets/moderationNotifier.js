// Як рішення модерації доходять до клієнтів (на всіх інстансах).
import { RoomPresence } from "./presence.js";
import { broadcastRoomUsers, broadcastRoomsState } from "./broadcast.js";
import { dmChannel } from "../constants/chat.constants.js";
import { lockFor } from "../modules/rooms/domain/roomPolicy.js";

/**
 * Прибирає всі сокети користувача із заборонених кімнат. Перехід у «Бєспрєдєл»
 * клієнт робить звичайним room:join; навіть якщо не зробить — повідомлень
 * закритої кімнати він уже не отримує.
 */
async function evict(io, userId, locks) {
  for (const s of await io.in(dmChannel(userId)).fetchSockets()) {
    const room = await RoomPresence.getSocketRoom(s.id);
    if (!room || !lockFor(locks, room)) continue;
    s.leave(room);
    await RoomPresence.leave(room, s.id);
    await broadcastRoomUsers(io, room, userId);
  }
  await broadcastRoomsState(io);
}

export const moderationNotifier = (io) => ({
  evict: (userId, locks) => evict(io, userId, locks),
  locksChanged: (userId, data) => io.to(dmChannel(userId)).emit("mod:locks", data),
  roleChanged: (userId, role) => io.to(dmChannel(userId)).emit("mod:role", { role }),
});
