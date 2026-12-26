import express from "express";
import cors from "cors";
import helmet from "helmet";
import compression from "compression";
import cookieParser from "cookie-parser";
import logger from "./config/logger.js";
import { env } from "./config/env.js";
import authRoutes from "./routes/auth.routes.js";
import messageRoutes from "./routes/message.routes.js";
import imageRoutes from "./routes/image.routes.js";
import galleryRoutes from "./routes/gallery.routes.js";
import roleRoutes from "./routes/role.routes.js";
import moderationActionRoutes from "./routes/moderationAction.routes.js";
import { pool } from "./config/database.js";
import { redisClient } from "./config/redis.js";
import { notFoundHandler } from "./middlewares/notFound.middleware.js";
import { globalExceptionHandler } from "./middlewares/globalException.middleware.js";

const CLIENT_URL = process.env.CLIENT_URL;

if (!CLIENT_URL) {
  logger.warn("CLIENT_URL не задано — CORS блокуватиме всі запити з браузера");
}

const app = express();

// Без trust proxy за nginx req.ip завжди = IP nginx, і IP-ліміти входу/
// реєстрації були б спільними для всіх користувачів (див. env.trustProxy).
app.set("trust proxy", env.trustProxy);

app.use(helmet());
app.use(
  cors({
    origin: CLIENT_URL || false,
    credentials: true,
  }),
);
app.use(compression());
app.use(cookieParser());
// Галерея підключається ДО глобального express.json(): фото йде JSON-ом
// у base64 (до ~2 МБ), а глобальний парсер має ліміт 100 КБ і відхилив би
// запит раніше. Власний парсер із потрібним лімітом — у gallery.routes.js.
app.use("/api/gallery", galleryRoutes);
app.use(express.json());
app.use(express.urlencoded({ extended: true }));

app.get("/health", (_req, res) => {
  res.status(200).json({ success: true, status: "ok" });
});

// Readiness: на відміну від /health (процес живий) перевіряє, що інстанс
// може обслуговувати трафік — досяжні PostgreSQL і Redis. Для балансувальника
// й оркестратора: не-готовий інстанс виключається з ротації, але не
// перезапускається.
const withTimeout = (promise, ms) =>
  Promise.race([
    promise,
    new Promise((_, reject) => setTimeout(() => reject(new Error("timeout")), ms).unref()),
  ]);

app.get("/ready", async (_req, res) => {
  const checks = { postgres: "ok", redis: "ok" };
  await Promise.all([
    withTimeout(pool.query("SELECT 1"), 2000).catch(() => {
      checks.postgres = "unavailable";
    }),
    withTimeout(redisClient.ping(), 2000).catch(() => {
      checks.redis = "unavailable";
    }),
  ]);
  const ready = Object.values(checks).every((v) => v === "ok");
  res.status(ready ? 200 : 503).json({ success: ready, status: ready ? "ready" : "not_ready", checks });
});

app.use("/api/auth", authRoutes);
app.use("/api/messages", messageRoutes);
app.use("/api/images", imageRoutes);
app.use("/api/roles", roleRoutes);
app.use("/api/moderation", moderationActionRoutes);

app.use(notFoundHandler);
app.use(globalExceptionHandler);

export default app;
