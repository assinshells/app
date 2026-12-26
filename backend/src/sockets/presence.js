import crypto from "node:crypto";
import { ROOM_IDS } from "../constants/chat.constants.js";
import { redisClient } from "../config/redis.js";
import logger from "../config/logger.js";

/**
 * RoomPresence — реєстр "хто онлайн і в якій кімнаті" у Redis, спільний для
 * всіх інстансів backend (раніше — Map у пам'яті одного процесу).
 *
 * Ключі:
 *   presence:room:{room}      HASH  socketId -> JSON { id, login, gender, color, status, instanceId }
 *   presence:sock:{socketId}  STRING  назва кімнати, у якій зараз сокет
 *   presence:alive:{instance} STRING  heartbeat інстансу, TTL = ALIVE_TTL_S
 *
 * Чому socketId -> кімната живе в Redis, а не в socket.data.currentRoom:
 * модерація (кік/бан) працює через io.fetchSockets(), а з Redis adapter це
 * RemoteSocket — його .data лише КОПІЯ, мутація не доходить до справжнього
 * сокета на іншому інстансі. Redis — єдине джерело істини про кімнату.
 *
 * Мертві інстанси: якщо процес впав (kill -9), його записи лишилися б у
 * HASH назавжди. Кожен запис позначений instanceId, інстанс раз на
 * HEARTBEAT_MS оновлює presence:alive:{id}; записи, чий інстанс не живий,
 * ігноруються при читанні і лениво видаляються.
 *
 * Відомі обмеження: якщо Redis був недоступний саме в момент disconnect
 * сокета на ЖИВОМУ інстансі, запис про нього лишається до рестарту цього
 * інстансу (тоді він перестає бути "живим" з тим самим id).
 */

export const HEARTBEAT_MS = 10_000;
export const ALIVE_TTL_S = 30;

const roomKey = (room) => `presence:room:${room}`;
const sockKey = (socketId) => `presence:sock:${socketId}`;
const aliveKey = (instanceId) => `presence:alive:${instanceId}`;

function parseEntry(raw) {
  try {
    return JSON.parse(raw);
  } catch {
    return null;
  }
}

/** uniqueByUser — один userId рахується й показується один раз (захист другого рівня). */
function uniqueByUser(entries) {
  const byUser = new Map();
  for (const entry of entries) byUser.set(entry.id, entry);
  return Array.from(byUser.values());
}

/** Прибирає службове поле instanceId з того, що йде клієнту. */
const toPublic = ({ instanceId: _instanceId, ...user }) => user;

export function createRoomPresence({
  redis = redisClient,
  instanceId = crypto.randomUUID(),
  rooms = ROOM_IDS,
} = {}) {
  let heartbeatTimer = null;

  async function beat() {
    try {
      await redis.set(aliveKey(instanceId), "1", { EX: ALIVE_TTL_S });
    } catch (err) {
      logger.warn(`Presence heartbeat не вдався: ${err.message}`);
    }
  }

  /** Живі записи кімнати. Записи мертвих інстансів видаляються. */
  async function readRoom(room, aliveCache = new Map()) {
    const raw = await redis.hGetAll(roomKey(room));
    const entries = [];
    const dead = [];

    for (const [socketId, json] of Object.entries(raw)) {
      const entry = parseEntry(json);
      if (!entry) {
        dead.push(socketId);
        continue;
      }
      if (!aliveCache.has(entry.instanceId)) {
        aliveCache.set(entry.instanceId, (await redis.exists(aliveKey(entry.instanceId))) === 1);
      }
      if (aliveCache.get(entry.instanceId)) entries.push(entry);
      else dead.push(socketId);
    }

    if (dead.length > 0) {
      redis.hDel(roomKey(room), dead).catch((err) =>
        logger.warn(`Presence: не вдалося прибрати застарілі записи ${room}: ${err.message}`),
      );
    }
    return entries;
  }

  return {
    instanceId,

    async start() {
      await beat();
      heartbeatTimer = setInterval(beat, HEARTBEAT_MS);
      heartbeatTimer.unref();
    },

    async stop() {
      if (heartbeatTimer) clearInterval(heartbeatTimer);
      heartbeatTimer = null;
      try {
        await redis.del(aliveKey(instanceId));
      } catch (err) {
        logger.warn(`Presence: не вдалося зняти heartbeat: ${err.message}`);
      }
    },

    /**
     * ownerInstanceId — інстанс, якому належить сокет. За замовчуванням це
     * поточний інстанс; модерація, що переносить ЧУЖИЙ (RemoteSocket) сокет,
     * передає власника явно (див. getOwnerInstance), інакше запис зник би
     * разом з інстансом-викликачем, хоча сокет живий.
     */
    async join(room, socketId, user, ownerInstanceId = instanceId) {
      await redis
        .multi()
        .hSet(roomKey(room), socketId, JSON.stringify({ ...user, instanceId: ownerInstanceId }))
        .set(sockKey(socketId), room)
        .exec();
    },

    async leave(room, socketId) {
      await redis.multi().hDel(roomKey(room), socketId).del(sockKey(socketId)).exec();
    },

    /** instanceId власника запису сокета в кімнаті, або undefined. */
    async getOwnerInstance(room, socketId) {
      const raw = await redis.hGet(roomKey(room), socketId);
      return (raw ? parseEntry(raw) : null)?.instanceId;
    },

    /** Кімната, у якій зараз сокет, або null. Єдине джерело істини (див. шапку). */
    async getSocketRoom(socketId) {
      return (await redis.get(sockKey(socketId))) ?? null;
    },

    /**
     * Точково оновлює status у вже наявному записі. true — запис існував
     * (тоді викликач розсилає room:users).
     */
    async updateStatus(room, socketId, status) {
      const raw = await redis.hGet(roomKey(room), socketId);
      const entry = raw ? parseEntry(raw) : null;
      if (!entry) return false;
      await redis.hSet(roomKey(room), socketId, JSON.stringify({ ...entry, status }));
      return true;
    },

    async listUsers(room) {
      return uniqueByUser(await readRoom(room)).map(toPublic);
    },

    async countUsers(room) {
      return uniqueByUser(await readRoom(room)).length;
    },

    /** Знімок {roomId: count} по УСІХ кімнатах, включно з порожніми (count: 0). */
    async countsByRoom() {
      const aliveCache = new Map();
      const counts = await Promise.all(
        rooms.map(async (room) => [room, uniqueByUser(await readRoom(room, aliveCache)).length]),
      );
      return Object.fromEntries(counts);
    },
  };
}

export const RoomPresence = createRoomPresence();
