import { redisClient } from "../config/redis.js";
import { REDIS_KEYS } from "../constants/auth.constants.js";
import { authConfig } from "../config/auth.config.js";

/**
 * TokenRepository — whitelist виданих refresh-токенів у Redis.
 * Ключ — jti токена, значення — userId. Наявність запису означає,
 * що токен ще не відкликано (logout, ротація, компрометація).
 */
export const TokenRepository = {
  async saveRefreshToken(jti, userId) {
    await redisClient.set(REDIS_KEYS.refreshToken(jti), String(userId), {
      EX: authConfig.jwt.refreshToken.ttlSeconds,
    });
  },

  // Атомарно "використати" токен: значення отримує лише один із запитів.
  async consumeRefreshToken(jti) {
    return redisClient.getDel(REDIS_KEYS.refreshToken(jti));
  },

  /** Відкликана сесія (logout): діє на всі її access і refresh токени. */
  async revokeSession(sid) {
    await redisClient.set(`session_revoked:${sid}`, "1", {
      EX: authConfig.jwt.refreshToken.ttlSeconds,
    });
  },

  async isSessionRevoked(sid) {
    return Boolean(sid) && (await redisClient.exists(`session_revoked:${sid}`)) === 1;
  },

  async deleteRefreshToken(jti) {
    await redisClient.del(REDIS_KEYS.refreshToken(jti));
  },
};