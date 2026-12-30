import { SOCKET_EVENTS } from "../constants/chat.constants.js";
import { redisClient } from "../config/redis.js";
import logger from "../config/logger.js";

// Позначка "цей сокет витіснено новою сесією". Живе в Redis, а не в
// socket.data: при кількох інстансах io.fetchSockets() повертає
// RemoteSocket, чий .data — лише копія, і мутація не долітає до справжнього
// сокета. Disconnect-обробник (chat.socket.js) читає позначку звідси.
const REPLACED_TTL_S = 30;
const replacedKey = (socketId) => `session:replaced:${socketId}`;

export const markReplaced = (socketId) =>
  redisClient.set(replacedKey(socketId), "1", { EX: REPLACED_TTL_S });

export const wasReplaced = async (socketId) =>
  (await redisClient.exists(replacedKey(socketId))) === 1;

const currentKey = (userId) => `session:current:${userId}`;

async function replace(io, socketId) {
  // Кожен сокет перебуває у власній кімнаті з назвою, рівною його id
  // (на будь-якому інстансі — через Redis adapter).
  for (const old of await io.in(socketId).fetchSockets()) {
    await markReplaced(old.id);
    old.emit(SOCKET_EVENTS.SESSION_REPLACED);
    old.disconnect(true);
  }
}

/**
 * singleSessionGuard — один акаунт = одна активна сесія; перемагає останнє
 * підключення.
 *
 * SET ... GET атомарно записує новий сокет і повертає попередній, тому з
 * одночасних підключень поточним лишається рівно одне. Попередник, який ще
 * не встиг підключитися (і тому його не видно), сам вийде в confirmSession.
 *
 * Серверний розрив socket.io-client не перепідключає, тож витіснені вкладки
 * не воюють із новою сесією.
 */
export const singleSessionGuard = (io) => async (socket, next) => {
  try {
    const userId = socket.data.userId;
    if (!userId) return next();

    const previous = await redisClient.set(currentKey(userId), socket.id, { GET: true });
    if (previous && previous !== socket.id) await replace(io, previous);
    next();
  } catch (err) {
    logger.warn(`singleSessionGuard: ${err.message}`);
    // Не блокуємо вхід через збій витіснення — presence і так
    // дедуплікується за userId (див. sockets/presence.js).
    next();
  }
};

/** Викликається на "connection": чи не з'явилася новіша сесія, поки тривав вхід. */
export async function confirmSession(socket) {
  const current = await redisClient.get(currentKey(socket.data.userId));
  if (!current || current === socket.id) return;
  await markReplaced(socket.id);
  socket.emit(SOCKET_EVENTS.SESSION_REPLACED);
  socket.disconnect(true);
}
