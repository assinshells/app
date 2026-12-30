import crypto from "crypto";
import { redisClient } from "../config/redis.js";
import { authConfig } from "../config/auth.config.js";
import { AUTH_ERRORS } from "../constants/auth.constants.js";
import { EmailAdapter } from "../adapters/email.adapter.js";
import { OtpProvider } from "../providers/otp.provider.js";
import { PasswordProvider } from "../providers/password.provider.js";
import { UserRepository } from "../repositories/user.repository.js";
import { AttemptCounterRepository } from "../repositories/attemptCounter.repository.js";
import {
  ConflictException,
  NotFoundException,
  OtpExpiredException,
  OtpInvalidException,
  RateLimitException,
  ValidationException,
} from "../exceptions/auth.exceptions.js";
import logger from "../config/logger.js";

const pendingKey = (userId) => `email_change:${userId}`;
const attemptsKey = (userId) => `email_change:attempts:${userId}`;
const counterKey = (kind, userId) => AttemptCounterRepository.loginFailKey(`\u0000email-${kind}:${userId}`);
const MAX_SENDS = 5;

const sameCode = (a, b) => a.length === b.length && crypto.timingSafeEqual(Buffer.from(a), Buffer.from(b));

/**
 * Email відновлює доступ до акаунта, тому змінюється у два кроки:
 * пароль -> код на НОВУ адресу -> підтвердження. Стара отримує сповіщення.
 */
export const EmailChangeService = {
  async request({ userId, email, password }) {
    const user = await UserRepository.findById(userId);
    if (!user) throw new NotFoundException();

    const { maxFailures, windowSeconds } = authConfig.loginGuard;
    const passwordKey = counterKey("password", userId);
    if ((await AttemptCounterRepository.increment(passwordKey, windowSeconds)) > maxFailures) {
      throw new RateLimitException();
    }
    // 400, а не 401: на 401 клієнт оновив би токен і повторив запит.
    if (!(await PasswordProvider.verify(password, user.password_hash))) {
      throw new ValidationException("Невірний поточний пароль");
    }
    await AttemptCounterRepository.reset(passwordKey);

    const existing = await UserRepository.findByEmail(email);
    if (existing && existing.id !== userId) throw new ConflictException(AUTH_ERRORS.EMAIL_TAKEN);

    // Інакше чужу скриньку можна було б засипати листами з кодами.
    if ((await AttemptCounterRepository.increment(counterKey("send", userId), windowSeconds)) > MAX_SENDS) {
      throw new RateLimitException();
    }

    const code = OtpProvider.generate();
    const EX = authConfig.otp.ttlSeconds;
    await redisClient.set(pendingKey(userId), JSON.stringify({ email, code }), { EX });
    await redisClient.del(attemptsKey(userId));
    await EmailAdapter.sendOtp(email, code);
    return { pending: true, email };
  },

  async confirm({ userId, code }) {
    const attempts = await redisClient.incr(attemptsKey(userId));
    if (attempts === 1) await redisClient.expire(attemptsKey(userId), authConfig.otp.ttlSeconds);
    if (attempts > authConfig.otp.maxAttempts) {
      await redisClient.del(pendingKey(userId));
      throw new OtpExpiredException();
    }

    const raw = await redisClient.get(pendingKey(userId));
    if (!raw) throw new OtpExpiredException();
    const pending = JSON.parse(raw);
    if (!sameCode(pending.code, code)) throw new OtpInvalidException();
    // Код одноразовий: застосовує лише той запит, що забрав запис.
    if ((await redisClient.getDel(pendingKey(userId))) !== raw) throw new OtpExpiredException();

    const before = await UserRepository.findById(userId);
    try {
      const updated = await UserRepository.updateEmail(userId, pending.email);
      if (!updated) throw new NotFoundException();
    } catch (err) {
      if (err.code === "23505") throw new ConflictException(AUTH_ERRORS.EMAIL_TAKEN);
      throw err;
    }

    if (before?.email && before.email !== pending.email) {
      EmailAdapter.sendEmailChanged(before.email).catch((err) =>
        logger.warn(`Сповіщення про зміну email не надіслано: ${err.message}`),
      );
    }
    return { email: pending.email };
  },
};
