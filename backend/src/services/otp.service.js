import crypto from "node:crypto";
import { OtpRepository } from "../repositories/otp.repository.js";
import { AttemptCounterRepository } from "../repositories/attemptCounter.repository.js";
import { OtpProvider } from "../providers/otp.provider.js";
import { authConfig } from "../config/auth.config.js";
import {
  OtpExpiredException,
  OtpInvalidException,
} from "../exceptions/auth.exceptions.js";

const sendsKey = (userId) => `otp_sends:${userId}`;
const checksKey = (userId) => `otp_checks:${userId}`;

// У Redis лежить не сам код, а HMAC від нього.
const digest = (userId, code) =>
  crypto
    .createHmac("sha256", authConfig.jwt.refreshToken.secret)
    .update(`otp:${userId}:${code}`)
    .digest("hex");

export const OtpService = {
  /** @returns {Promise<string|null>} null — годинний ліміт листів вичерпано. */
  async generateOtp(userId) {
    const sends = await AttemptCounterRepository.increment(sendsKey(userId), 3600);
    if (sends > authConfig.otp.maxSendsPerHour) return null;

    const otp = OtpProvider.generate();
    await OtpRepository.saveOtp(userId, digest(userId, otp));
    // Лічильник спроб на один код скидається, добовий — ні.
    await OtpRepository.deleteAttempts(userId);
    return otp;
  },

  /** Перевіряє код і витрачає його. */
  async validateOtp(userId, otpCode) {
    const checks = await AttemptCounterRepository.increment(checksKey(userId), 86400);
    if (checks > authConfig.otp.maxChecksPerDay) throw new OtpExpiredException();

    const attempts = await OtpRepository.incrementAttempts(userId);
    if (attempts > authConfig.otp.maxAttempts) {
      await this.invalidateOtp(userId);
      throw new OtpExpiredException();
    }

    const expected = digest(userId, otpCode);
    const stored = await OtpRepository.getOtp(userId);
    if (!stored) throw new OtpExpiredException();
    if (stored !== expected) throw new OtpInvalidException();
    if ((await OtpRepository.takeOtp(userId)) !== expected) throw new OtpExpiredException();

    await OtpRepository.deleteAttempts(userId);
    await AttemptCounterRepository.reset(checksKey(userId));
    return true;
  },

  async invalidateOtp(userId) {
    await OtpRepository.deleteOtp(userId);
    await OtpRepository.deleteAttempts(userId);
  },

  async createVerifiedToken(userId) {
    const token = OtpProvider.generateVerifiedToken();
    await OtpRepository.saveVerifiedToken(token, userId);
    return token;
  },

  async consumeVerifiedToken(token) {
    return OtpRepository.takeVerifiedToken(token);
  },
};
