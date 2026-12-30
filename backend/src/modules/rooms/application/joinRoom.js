import { admit, lockFor } from "../domain/roomPolicy.js";

/**
 * Сценарій входу в кімнату. Про Socket.IO нічого не знає: транспорт передає
 * member — { socketId, userId, profile, enter(room), leave(room),
 * roomUsersChanged(room), roomsChanged() }.
 *
 * Повертає знімок кімнати та системні події. Події транспорт розсилає ПІСЛЯ
 * ack зі знімком, інакше клієнт затер би їх історією.
 */
export function createJoinRoom({ access, presence, history }) {
  async function move(member, room, systemEvents) {
    const previous = await presence.getSocketRoom(member.socketId);
    if (previous === room) return;

    const { login, gender, color } = member.profile;
    const announce = (scopeRoom, event) =>
      systemEvents.push({ scopeRoom, payload: { event, login, gender, color, room } });

    if (previous) {
      member.leave(previous);
      await presence.leave(previous, member.socketId);
      await member.roomUsersChanged(previous);
      announce(previous, "switch");
    }
    member.enter(room);
    await presence.join(room, member.socketId, member.profile);
    await member.roomUsersChanged(room);
    await member.roomsChanged();
    announce(room, "join");
  }

  return async function joinRoom(member, requested) {
    const systemEvents = [];
    let wanted = requested;
    // Повтор потрібен, лише якщо бан з'явився, поки тривав вхід.
    // «Бєспрєдєл» не блокується, тому цикл завершується.
    for (;;) {
      const locks = await access.locksOf(member.userId);
      const { room, blocked } = admit(locks, wanted);
      await move(member, room, systemEvents);
      if (lockFor(await access.locksOf(member.userId), room)) {
        wanted = room;
        continue;
      }

      const [messages, users] = await Promise.all([history(room), presence.listUsers(room)]);
      return {
        snapshot: { room, locks, blocked, messages, users, count: users.length },
        systemEvents,
      };
    }
  };
}
