import { redisClient } from "../config/redis.js";
import logger from "../config/logger.js";

/**
 * Ковзне вікно в Redis (sorted set) — спільний для всіх інстансів backend
 * лічильник частоти. Раніше такі ліміти жили в пам'яті процесу
 * (socket.data, Map), тому з другим інстансом вони множилися на N.
 *
 * Весь цикл "очистити старі -> порахувати -> додати" виконується одним
 * Lua-скриптом (атомарно), час береться з Redis (TIME), а не з годинників
 * різних інстансів, які можуть розходитись.
 *
 * Політика відмови — fail-open: якщо Redis недоступний, запит
 * пропускається (з warn у лог). Недоступний ліміт не повинен
 * зупиняти весь чат; інші перевірки (бани, мут, валідація) лишаються.
 */
const SCRIPT = `
local key = KEYS[1]
local windowMs = tonumber(ARGV[1])
local max = tonumber(ARGV[2])
local t = redis.call('TIME')
local now = t[1] * 1000 + math.floor(t[2] / 1000)
redis.call('ZREMRANGEBYSCORE', key, 0, now - windowMs)
local count = redis.call('ZCARD', key)
if count >= max then
  local oldest = redis.call('ZRANGE', key, 0, 0, 'WITHSCORES')
  return {1, windowMs - (now - tonumber(oldest[2]))}
end
redis.call('ZADD', key, now, now .. ':' .. count)
redis.call('PEXPIRE', key, windowMs)
return {0, 0}
`;

/**
 * createSlidingWindowLimiter — фабрика, щоб у тестах можна було підставити
 * окремий Redis-клієнт. consume(key, { windowMs, max }) ->
 * { limited, retryAfterMs }.
 */
export function createSlidingWindowLimiter(redis = redisClient) {
  return {
    async consume(key, { windowMs, max }) {
      try {
        const [limited, retryAfterMs] = await redis.eval(SCRIPT, {
          keys: [key],
          arguments: [String(windowMs), String(max)],
        });
        return { limited: Number(limited) === 1, retryAfterMs: Math.max(0, Number(retryAfterMs)) };
      } catch (err) {
        logger.warn(`Redis-ліміт недоступний (fail-open) для ${key}: ${err.message}`);
        return { limited: false, retryAfterMs: 0 };
      }
    },
  };
}

export const slidingWindowLimiter = createSlidingWindowLimiter();
