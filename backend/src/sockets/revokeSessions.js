import { dmChannel, SOCKET_EVENTS } from "../constants/chat.constants.js";

/** Розриває всі сокети акаунта (на всіх інстансах) після зміни пароля. */
export function revokeSockets(io, userId) {
  if (!io) return;
  io.to(dmChannel(userId)).emit(SOCKET_EVENTS.SESSION_REVOKED);
  io.in(dmChannel(userId)).disconnectSockets(true);
}

export const sessionChannel = (sid) => `sid:${sid}`;

/** Вихід з акаунта: розриває сокети лише цієї сесії. */
export function revokeSessionSockets(io, sid) {
  if (!io || !sid) return;
  io.to(sessionChannel(sid)).emit(SOCKET_EVENTS.SESSION_REVOKED);
  io.in(sessionChannel(sid)).disconnectSockets(true);
}
