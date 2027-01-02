import { SOCKET_EVENTS, ROOM_IDS } from "../constants/chat.constants.js";
import { RoomPresence } from "./presence.js";
import logger from "../config/logger.js";
import { coalesce } from "./coalesce.js";
import { createEventBatch } from "./eventBatch.js";
import { redisClient } from "../config/redis.js";

/**
 * Розсилки складу кімнат.
 *
 * Повний список на кожну зміну — це квадратичний трафік, тому зазвичай
 * іде лише різниця (room:users:delta), прочитана з актуального стану. Раз на
 * FULL_SNAPSHOT_MS замість неї йде повний знімок — він виправляє можливі
 * розбіжності. Інстанс шле не частіше разу на BROADCAST_INTERVAL_MS на кімнату.
 *
 * Функції НІКОЛИ не відхиляють проміс: їх часто викликають без await, а
 * необроблене відхилення веде до shutdown процесу (див. server.js).
 */
export const BROADCAST_INTERVAL_MS = 500;
export const FULL_SNAPSHOT_MS = 30_000;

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

const roomStates = new WeakMap(); // io -> Map(room -> { changed, full, fullAt })

function roomState(io, room) {
  if (!roomStates.has(io)) roomStates.set(io, new Map());
  const rooms = roomStates.get(io);
  if (!rooms.has(room)) rooms.set(room, { changed: new Set(), full: false, fullAt: 0 });
  return rooms.get(room);
}

/** userId — хто змінився (увійшов, вийшов, змінив статус); без нього — повний знімок. */
export const broadcastRoomUsers = (io, room, userId) => {
  const state = roomState(io, room);
  if (userId === undefined) state.full = true;
  else state.changed.add(Number(userId));

  return coalesced(io, `room:${room}`, async () => {
    const changed = [...state.changed];
    const full = state.full || Date.now() - state.fullAt >= FULL_SNAPSHOT_MS;
    state.changed.clear();
    state.full = false;

    let users;
    try {
      users = await RoomPresence.listUsers(room);
    } catch (err) {
      state.full = true; // зміни не губимо: наступна розсилка буде повною
      throw err;
    }

    if (full) {
      state.fullAt = Date.now();
      io.to(room).emit(SOCKET_EVENTS.ROOM_USERS, { room, users, count: users.length });
      return;
    }
    const present = new Map(users.map((user) => [user.id, user]));
    io.to(room).emit(SOCKET_EVENTS.ROOM_USERS_DELTA, {
      room,
      upsert: changed.filter((id) => present.has(id)).map((id) => present.get(id)),
      remove: changed.filter((id) => !present.has(id)),
      count: users.length,
    });
  });
};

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
