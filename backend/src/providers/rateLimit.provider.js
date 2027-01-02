import rateLimit from "express-rate-limit";
import { RedisRateStore } from "./redisRateStore.js";
import { authConfig } from "../config/auth.config.js";
import { AUTH_ERRORS } from "../constants/auth.constants.js";
import { GALLERY_LIMITS } from "../constants/gallery.constants.js";

const makeRateLimiter = (name, maxRequests) =>
  rateLimit({
    store: new RedisRateStore(name),
    windowMs: authConfig.rateLimit.windowMs,
    max: maxRequests,
    standardHeaders: true,
    legacyHeaders: false,
    handler: (_req, res) => {
      res.status(429).json({
        success: false,
        error: {
          code: "RATE_LIMIT_EXCEEDED",
          message: AUTH_ERRORS.RATE_LIMIT_EXCEEDED,
        },
      });
    },
  });

// Завантаження в фотогалерею — рахується по userId (роут стоїть після
// authGuard), а не по IP: за nginx усі користувачі мають спільний IP.
const galleryUploadLimiter = rateLimit({
  store: new RedisRateStore("gallery"),
  windowMs: GALLERY_LIMITS.UPLOAD_RATE_WINDOW_MS,
  max: GALLERY_LIMITS.UPLOAD_RATE_MAX,
  standardHeaders: true,
  legacyHeaders: false,
  keyGenerator: (req) => `gallery:${req.userId}`,
  handler: (_req, res) => {
    res.status(429).json({
      success: false,
      error: {
        code: "RATE_LIMIT_EXCEEDED",
        message: AUTH_ERRORS.RATE_LIMIT_EXCEEDED,
      },
    });
  },
});

export const RateLimitProvider = {
  login: makeRateLimiter("login", authConfig.rateLimit.login.max),
  register: makeRateLimiter("register", authConfig.rateLimit.register.max),
  forgotPassword: makeRateLimiter("forgotPassword", authConfig.rateLimit.forgotPassword.max),
  verifyOtp: makeRateLimiter("verifyOtp", authConfig.rateLimit.verifyOtp.max),
  resetPassword: makeRateLimiter("resetPassword", authConfig.rateLimit.resetPassword.max),
  refresh: makeRateLimiter("refresh", authConfig.rateLimit.refresh.max),
  registrationSession: makeRateLimiter("registrationSession", authConfig.rateLimit.refresh.max),
  galleryUpload: galleryUploadLimiter,
};
