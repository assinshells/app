import { createClient } from 'redis';
import logger from './logger.js';

// Спроби не припиняються ніколи: клієнт, що здався, лишав би живий, але
// непрацездатний процес.
export const reconnectDelay = (retries) =>
  Math.min(100 * 2 ** Math.min(retries, 10), 5000) + Math.floor(Math.random() * 200);

const redisClient = createClient({
  url: process.env.REDIS_URL,
  // Під час розриву команди одразу повертають помилку, а не чекають у черзі.
  disableOfflineQueue: true,
  socket: {
    reconnectStrategy: (retries) => {
      const delay = reconnectDelay(retries);
      logger.warn(`Перепідключення до Redis через ${delay}мс (спроба ${retries + 1})`);
      return delay;
    },
  },
});

redisClient.on('error', (err) => {
  logger.error(`Помилка клієнта Redis: ${err.message}`);
});

// Окремий клієнт для підписок: у RESP2 з'єднання в режимі SUBSCRIBE не може
// виконувати звичайні команди, тому Socket.IO Redis adapter отримує пару
// pub (redisClient) + sub (redisSubscriber).
// Підписнику черга потрібна, щоб відновити підписки після розриву.
const redisSubscriber = redisClient.duplicate({ disableOfflineQueue: false });

redisSubscriber.on('error', (err) => {
  logger.error(`Помилка Redis-підписника: ${err.message}`);
});

redisClient.on('reconnecting', () => {
  logger.warn('Перепідключення клієнта Redis...');
});

redisClient.on('ready', () => {
  logger.info('Клієнт Redis готовий');
});

// Redis adapter Socket.IO викликає publish без catch: без цього збій Redis під
// час будь-якої розсилки став би unhandledRejection і зупинив би процес.
const publish = redisClient.publish.bind(redisClient);
redisClient.publish = (...args) =>
  publish(...args).catch((err) => {
    logger.warn(`Redis publish не вдався: ${err.message}`);
    return 0;
  });

const connectRedis = async () => {
  try {
    await redisClient.connect();
    await redisSubscriber.connect();
    await redisClient.ping();
    logger.info('Redis успішно підключено');
  } catch (err) {
    logger.error(`Не вдалося підключитися до Redis: ${err.message}`);
    throw err;
  }
};

const disconnectRedis = async () => {
  try {
    if (redisSubscriber.isOpen) await redisSubscriber.quit();
    if (redisClient.isOpen) await redisClient.quit();
    logger.info("З'єднання з Redis закрито");
  } catch (err) {
    logger.error(`Помилка відключення Redis: ${err.message}`);
  }
};

export { redisClient, redisSubscriber, connectRedis, disconnectRedis };
