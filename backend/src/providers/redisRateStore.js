import { redisClient } from "../config/redis.js";

// Простір імен за назвою БД: два застосунки на одному Redis не ділять ліміти.
const namespace = () => new URL(process.env.DATABASE_URL).pathname.slice(1) || "app";

/** Сховище express-rate-limit у Redis: спільне для інстансів і переживає рестарт. */
export class RedisRateStore {
  constructor(name) {
    this.prefix = `rl:${namespace()}:${name}:`;
  }

  init({ windowMs }) {
    this.windowMs = windowMs;
  }

  async increment(key) {
    const name = this.prefix + key;
    const [hits, , ttl] = await redisClient.multi().incr(name).pExpire(name, this.windowMs, "NX").pTTL(name).exec();
    return { totalHits: Number(hits), resetTime: new Date(Date.now() + Number(ttl)) };
  }

  async decrement(key) {
    await redisClient.decr(this.prefix + key);
  }

  async resetKey(key) {
    await redisClient.del(this.prefix + key);
  }
}
