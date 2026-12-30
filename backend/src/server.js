import { startImageRetention } from "./services/imageRetention.service.js";
import { backfillLoginKeys } from "./services/loginKeys.service.js";
import "dotenv/config";
import http from "http";
import app from "./app.js";
import logger from "./config/logger.js";
import { env, assertRequiredEnv } from "./config/env.js";
import { connectDatabase, pool } from "./config/database.js";
import { createAdapter } from "@socket.io/redis-adapter";
import { redisClient, redisSubscriber, connectRedis, disconnectRedis } from "./config/redis.js";
import { runMigrations } from "./db/migrate.js";
import { RoomPresence } from "./sockets/presence.js";
import { createSocketServer } from "./config/socket.js";
import { initSockets } from "./sockets/index.js";
import { ensureSuperadmin } from "./services/superadminBootstrap.service.js";
import { ensureModBot } from "./services/modBot.service.js";
import { ensureQuizBot } from "./services/quizBootstrap.service.js";

try {
  assertRequiredEnv();
} catch (err) {
  logger.error(err.message);
  process.exit(1);
}

const PORT = env.port;

const httpServer = http.createServer(app);
const io = createSocketServer(httpServer);
initSockets(io, { trustProxy: app.get("trust proxy fn") });

// Контролеру зміни пароля потрібен io, щоб розірвати сокети акаунта.
app.set("io", io);

let shuttingDown = false;
const shutdown = async (signal, exitCode = 0) => {
  if (shuttingDown) return;
  shuttingDown = true;
  logger.info(`Отримано ${signal}. Починаємо штатне завершення роботи...`);

  const forceExitTimer = setTimeout(() => {
    logger.error("Час на штатне завершення вичерпано. Примусовий вихід.");
    process.exit(1);
  }, 15000);

  forceExitTimer.unref();

  try {
    await new Promise((resolve) => io.close(resolve));
    logger.info("Сервер Socket.IO зупинено");

    // Знімаємо heartbeat: записи presence цього інстансу, які не встигли
    // прибрати disconnect-обробники, стають "мертвими" і ігноруються.
    await RoomPresence.stop();

    await new Promise((resolve) => httpServer.close(resolve));
    logger.info("HTTP-сервер зупинено");

    await pool.end();
    logger.info("Пул PostgreSQL закрито");

    await disconnectRedis();
    logger.info("З'єднання з Redis закрито");

    logger.info("Штатне завершення роботи завершено");
    clearTimeout(forceExitTimer);
    process.exit(exitCode);
  } catch (err) {
    logger.error(`Помилка під час завершення роботи: ${err.message}`);
    process.exit(1);
  }
};

process.on("SIGINT", () => shutdown("SIGINT"));
process.on("SIGTERM", () => shutdown("SIGTERM"));

process.on("unhandledRejection", (reason) => {
  logger.error(`Необроблене відхилення: ${String(reason)}`);
  shutdown("unhandledRejection", 1);
});

process.on("uncaughtException", (err) => {
  logger.error(`Необроблений виняток: ${err.message}`, { stack: err.stack });
  shutdown("uncaughtException", 1);
});

const start = async () => {
  try {
    await connectDatabase();
    // Міграції — до всього іншого (bootstrap-сервіси нижче читають users).
    // Advisory lock у раннері робить одночасний старт кількох інстансів безпечним.
    await runMigrations(pool);
    await connectRedis();
    // Redis adapter: io.to(room).emit і fetchSockets працюють крізь усі
    // інстанси. Підключається ПІСЛЯ connectRedis (клієнти мають бути відкриті).
    io.adapter(createAdapter(redisClient, redisSubscriber));
    await RoomPresence.start();
    startImageRetention(env.images.retentionDays);
    await backfillLoginKeys();
    await ensureSuperadmin();
    await ensureQuizBot();
    await ensureModBot();
    httpServer.listen(PORT, () => {
      logger.info(`Сервер запущено на порту ${PORT} [${process.env.NODE_ENV}]`);
    });
  } catch (err) {
    logger.error(`Не вдалося запустити сервер: ${err.message}`);
    process.exit(1);
  }
};

start();
