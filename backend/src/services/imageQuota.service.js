import { redisClient } from "../config/redis.js";
import { env } from "../config/env.js";
import { BaseException } from "../exceptions/base.exception.js";

export class ImageQuotaException extends BaseException {
  constructor() {
    super("Вичерпано добовий ліміт завантаження зображень", 429, "IMAGE_QUOTA_EXCEEDED");
  }
}

/** Скільки байтів картинок користувач може надіслати за добу. 0 — без ліміту. */
export function createImageQuota({ redis = redisClient, limitBytes = env.images.dailyQuotaBytes } = {}) {
  const WINDOW_MS = 24 * 60 * 60 * 1000;

  return {
    /** Атомарно резервує місце; повертає release() на випадок, якщо збереження не вдалося. */
    async reserve(userId, bytes) {
      if (!limitBytes) return async () => {};
      const key = `quota:image:${userId}`;
      const release = () => redis.decrBy(key, bytes);
      const [total] = await redis.multi().incrBy(key, bytes).pExpire(key, WINDOW_MS, "NX").exec();
      if (Number(total) > limitBytes) {
        await release();
        throw new ImageQuotaException();
      }
      return release;
    },
  };
}

export const ImageQuota = createImageQuota();
