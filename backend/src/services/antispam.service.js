import { LIMITS, normalize, isSimilar, checkLinks, similarityBands } from "./antispam.rules.js";
import { BaseException } from "../exceptions/base.exception.js";

const MESSAGES = {
  MUTED: "Забагато порушень. Зачекайте хвилину",
  TOO_FAST: "Ви надсилаєте повідомлення занадто часто",
  FLOOD: "Забагато тексту за короткий час",
  DUPLICATE: "Ви вже надсилали таке повідомлення",
  COPY_SPAM: "Цей текст уже масово розсилають",
  TOO_MANY_LINKS: `Не більше ${LIMITS.MAX_LINKS} посилань у повідомленні`,
  LINK_BLOCKED: "Це посилання заборонене",
  LINK_PHISHING: "Посилання схоже на фішингове",
  LINK_NOT_ALLOWED: "Посилання на цей сайт не дозволені",
};

export class SpamException extends BaseException {
  constructor(code) {
    super(MESSAGES[code], 429, code);
  }
}

function findViolation(history, { now, scope, norm, length }) {
  const recent = (ms) => history.filter((m) => now - m.at < ms);
  if (history[0] && now - history[0].at < LIMITS.COOLDOWN_MS) return "TOO_FAST";
  if (recent(LIMITS.RATE.ms).length >= LIMITS.RATE.count) return "TOO_FAST";
  if (recent(LIMITS.BURST.ms).length >= LIMITS.BURST.count) return "TOO_FAST";
  const chars = recent(LIMITS.VOLUME.ms).reduce((sum, m) => sum + m.length, length);
  if (chars > LIMITS.VOLUME.chars) return "FLOOD";
  const previous = recent(LIMITS.DUPLICATE_MS).find((m) => m.scope === scope);
  // команди бота (!очки, !топ) можна повторювати
  if (norm && previous?.norm && isSimilar(previous.norm, norm)) return "DUPLICATE";
  return null;
}

export function createAntiSpam(redis, now = Date.now) {
  const read = async (key) => (await redis.lRange(key, 0, -1)).map((s) => JSON.parse(s));
  const push = async (key, entry, size, ttlMs) => {
    await redis.lPush(key, JSON.stringify(entry));
    await redis.lTrim(key, 0, size - 1);
    await redis.pExpire(key, ttlMs);
  };

  // Одна корзина на смугу MinHash: userId -> його останнє повідомлення в ній.
  async function isMassCopy(userId, norm, at) {
    const keys = similarityBands(norm).map((band) => `antispam:copy:${band}`);
    const entry = JSON.stringify({ at, norm });
    // Спершу записуємо, потім читаємо: одночасні копії бачать одна одну.
    // Команди одного тіку node-redis відправляє одним пакетом.
    const buckets = await Promise.all(
      keys.map(async (key) => {
        const [, , bucket] = await Promise.all([
          redis.hSet(key, String(userId), entry),
          redis.pExpire(key, LIMITS.COPY.ms),
          redis.hGetAll(key),
        ]);
        return [key, bucket];
      }),
    );

    const users = new Set();
    const seen = new Map(); // той самий текст лежить у кількох корзинах
    for (const [key, bucket] of buckets) {
      const stale = [];
      for (const [user, raw] of Object.entries(bucket)) {
        const other = JSON.parse(raw);
        if (at - other.at >= LIMITS.COPY.ms) {
          stale.push(user);
          continue;
        }
        if (users.has(user)) continue;
        if (!seen.has(other.norm)) seen.set(other.norm, isSimilar(other.norm, norm));
        if (seen.get(other.norm)) users.add(user);
        if (users.size >= LIMITS.COPY.users) return true;
      }
      // Ключ, який постійно оновлюється, інакше накопичував би старі записи.
      if (stale.length) await redis.hDel(key, stale);
    }
    return false;
  }

  async function inspect(userId, scope, text) {
    const key = `antispam:user:${userId}`;
    const at = now();
    const command = text.startsWith("!");
    const norm = text && !command ? normalize(text) : "";
    const entry = { at, scope, norm, length: text.length };

    const own = findViolation(await read(key), { ...entry, now: at });
    if (own) return own;
    const link = checkLinks(text);
    if (link) return link;

    // копії від різних акаунтів
    if (norm.length >= LIMITS.COPY.minLength && (await isMassCopy(userId, norm, at))) return "COPY_SPAM";

    await push(key, entry, LIMITS.BURST.count, Math.max(LIMITS.BURST.ms, LIMITS.DUPLICATE_MS));
    return null;
  }

  return {
    /** Кидає SpamException, якщо повідомлення слід відхилити. */
    async assertAllowed({ userId, scope, text }) {
      if (await redis.get(`antispam:mute:${userId}`)) throw new SpamException("MUTED");

      // замок: паралельні відправки не мають обходити ліміти
      const lock = `antispam:lock:${userId}`;
      if (!(await redis.set(lock, "1", { NX: true, PX: 5000 }))) throw new SpamException("TOO_FAST");
      try {
        const code = await inspect(userId, scope, typeof text === "string" ? text.trim().slice(0, 1000) : "");
        if (!code) return;

        const strikes = `antispam:strikes:${userId}`;
        const count = await redis.incr(strikes);
        if (count === 1) await redis.pExpire(strikes, LIMITS.STRIKES.ms);
        if (count >= LIMITS.STRIKES.count) {
          await redis.set(`antispam:mute:${userId}`, "1", { PX: LIMITS.STRIKES.muteMs });
        }
        throw new SpamException(code);
      } finally {
        await redis.del(lock);
      }
    },
  };
}
