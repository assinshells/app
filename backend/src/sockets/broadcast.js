import { SOCKET_EVENTS, ROOM_IDS } from "../constants/chat.constants.js";
import { RoomPresence } from "./presence.js";
import logger from "../config/logger.js";
import { coalesce } from "./coalesce.js";
import { createEventBatch } from "./eventBatch.js";
import { redisClient } from "../config/redis.js";

/**
 * Розсилки складу кімнат.
 *
 * Кожна розсилка — повний знімок для всіх отримувачів, тому без об'єднання
 * N одночасних входів дають порядку N² повідомлень. Інстанс шле не частіше
 * разу на BROADCAST_INTERVAL_MS на кімнату (і окремо на список кімнат).
 *
 * Функції НІКОЛИ не відхиляють проміс: їх часто викликають без await, а
 * необроблене відхилення веде до shutdown процесу (див. server.js).
 */
export const BROADCAST_INTERVAL_MS = 500;

const pending = new WeakMap(); // io -> Map(ключ -> trigger)

function coalesced(io, key, send) {
  if (!pending.has(io)) pending.set(io, new Map());
  const triggers = pending.get(io);
  if (!triggers.has(key)) {
    triggers.set(
      key,
      coalesce(
        () => send().catch((err) => logger.warn(`Розсилка ${key} не вдалася: ${err.message}`)),
        BROADCAST_INTERVAL_MS,
      ),
    );
  }
  return triggers.get(key)();
}

export const broadcastRoomUsers = (io, room) =>
  coalesced(io, `room:${room}`, async () => {
    const users = await RoomPresence.listUsers(room);
    io.to(room).emit(SOCKET_EVENTS.ROOM_USERS, { room, users, count: users.length });
  });

export const broadcastRoomsState = (io) =>
  coalesced(io, "rooms", async () => {
    io.emit(SOCKET_EVENTS.ROOMS_STATE, await RoomPresence.countsByRoom());
  });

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
const batches = new WeakMap(); // io -> eventBatch

function emitSystem(io, scopeRoom, data) {
  io.to(scopeRoom).emit(SOCKET_EVENTS.SYSTEM_EVENT, {
    id: `sys-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
    type: "system",
    ...data,
    timestamp: Date.now(),
  });
}

function batchFor(io) {
  if (!batches.has(io)) {
    batches.set(
      io,
      createEventBatch({
        redis: redisClient,
        rooms: ROOM_IDS,
        emit: (scopeRoom, data) => emitSystem(io, scopeRoom, data),
        onError: (err) => logger.warn(`Групування подій не вдалося: ${err.message}`),
      }),
    );
  }
  return batches.get(io);
}

/** Як і інші розсилки, НІКОЛИ не відхиляє проміс. */
export async function broadcastSystemEvent(io, scopeRoom, { event, login, gender, color, room }) {
  const user = { login, gender, color };
  try {
    await batchFor(io).add(scopeRoom, { event, room, user });
  } catch (err) {
    // Redis не відповів: показуємо одразу, без групування.
    logger.warn(`Черга подій недоступна: ${err.message}`);
    emitSystem(io, scopeRoom, { event, room, users: [user] });
  }
}
