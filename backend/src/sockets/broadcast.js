import { SOCKET_EVENTS } from "../constants/chat.constants.js";
import { RoomPresence } from "./presence.js";
import logger from "../config/logger.js";

/**
 * Розсилки складу кімнат.
 *
 * Presence тепер у Redis, тому обидві функції асинхронні. Вони НІКОЛИ не
 * відхиляють проміс: їх часто викликають без await, а необроблене
 * відхилення в цьому проєкті веде до shutdown процесу (див. server.js).
 */
export async function broadcastRoomUsers(io, room) {
  try {
    const users = await RoomPresence.listUsers(room);
    io.to(room).emit(SOCKET_EVENTS.ROOM_USERS, { room, users, count: users.length });
  } catch (err) {
    logger.warn(`broadcastRoomUsers(${room}) не вдався: ${err.message}`);
  }
}

export async function broadcastRoomsState(io) {
  try {
    io.emit(SOCKET_EVENTS.ROOMS_STATE, await RoomPresence.countsByRoom());
  } catch (err) {
    logger.warn(`broadcastRoomsState не вдався: ${err.message}`);
  }
}

/**
 * broadcastSystemEvent — розсилає системне повідомлення (вхід/перехід/
 * вихід) учасникам КОНКРЕТНОЇ Socket.IO room через io.to(scopeRoom) —
 * не глобально. scopeRoom — це КОМУ видно ефект (хто повинен побачити
 * рядок у своїй стрічці), а payload.room — це НАЗВА кімнати, згадана в
 * тексті повідомлення; для події 'switch' вони РІЗНІ: розсилається в
 * СТАРУ кімнату (scopeRoom), а текст називає НОВУ (payload.room), див.
 * joinRoom нижче. gender потрібен фронтенду, щоб обрати форму дієслова
 * (див. shared/lib/systemMessage.js).
 */
export function broadcastSystemEvent(io, scopeRoom, { event, login, gender, color, room }) {
  io.to(scopeRoom).emit(SOCKET_EVENTS.SYSTEM_EVENT, {
    id: `sys-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
    type: "system",
    event,
    login,
    gender,
    color,
    room,
    timestamp: Date.now(),
  });
}
