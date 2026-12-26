import { SOCKET_EVENTS } from "../constants/chat.constants.js";
import { RoomPresence } from "./presence.js";
import logger from "../config/logger.js";

/**
 * Винесено з chat.socket.js: ці розсилки потрібні і
 * sockets/moderationEnforcement.js (кік/бан змінює склад кімнати).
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
