// Перевірка повідомлення з урахуванням словників кімнати, Strike і цькування.
import { detect } from "../toxicity/detector.js";
import { ROOM_DEFAULTS } from "../toxicity/dictionaries.js";

export const STRIKE_LIMIT = 3;
const STRIKE_TTL_S = (Number(process.env.STRIKE_TTL_HOURS) || 24) * 3600;
const BULLYING = { count: 3, ttlS: 30 * 60 };
const CACHE_MS = 15_000;

const strikeKey = (userId) => `mod:strikes:${userId}`;

export function createToxicity(redis, repo, now = Date.now) {
  let cache = null;
  const data = async () => {
    if (!cache || now() - cache.at > CACHE_MS) cache = { at: now(), ...(await repo.load()) };
    return cache;
  };

  return {
    invalidate: () => { cache = null; },
    data,

    async inspect({ userId, room, text, mentions, refTargets = [] }) {
      const { words, rules } = await data();
      const local = words.filter((w) => w.room === "" || w.room === room);
      const off = new Set(ROOM_DEFAULTS[room] ?? []);
      for (const r of rules.filter((x) => x.room === room)) {
        if (r.enabled) off.delete(r.category);
        else off.add(r.category);
      }

      const result = detect(text, {
        custom: local.filter((w) => !w.allow),
        allow: local.filter((w) => w.allow).map((w) => w.word),
        disabled: [...off],
        mentions: [...mentions, ...refTargets],
        directed: refTargets.length > 0,
      });

      // Травля: кілька ворожих повідомлень тій самій людині за пів години
      const target = result.target ?? refTargets[0];
      if (target && result.hostile && !off.has("bullying")) {
        const key = `mod:bully:${userId}:${target}`;
        const count = await redis.incr(key);
        if (count === 1) await redis.expire(key, BULLYING.ttlS);
        const heavier = ["threat", "discrimination", "sexual"].includes(result.category);
        if (count >= BULLYING.count && !heavier) return "bullying";
      }
      return result.category;
    },

    async addStrike(userId) {
      const count = await redis.incr(strikeKey(userId));
      await redis.expire(strikeKey(userId), STRIKE_TTL_S);
      return count;
    },
    resetStrikes: (userId) => redis.del(strikeKey(userId)),
  };
}
