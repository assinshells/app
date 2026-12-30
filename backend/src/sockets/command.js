import logger from "../config/logger.js";
import { redisClient } from "../config/redis.js";
import { createRateLimiter } from "../services/rateLimiter.js";
import { COMMAND_LIMITS, DEFAULT_COMMAND_LIMIT } from "../constants/limits.constants.js";

export const commandLimiter = createRateLimiter(redisClient);

/** Черга завдань одного сокета: наступне стартує після завершення попереднього. */
export function createQueue() {
  let tail = Promise.resolve();
  return (task) => {
    const run = tail.then(task);
    tail = run.catch(() => {});
    return run;
  };
}

const isPayload = (value) =>
  value === undefined ||
  value === null ||
  typeof value === "string" ||
  Object.getPrototypeOf(value) === Object.prototype;

/**
 * onCommand — єдиний спосіб приймати команду від клієнта:
 * форма payload -> ліміт (на користувача й подію, спільний для інстансів) ->
 * обробник. Жодна помилка не стає unhandledRejection (вона зупиняє процес).
 *
 * queue — черга з createQueue(); завдання стає в неї одразу при отриманні
 * події, тому порядок із disconnect зберігається.
 */
export function onCommand(socket, event, handler, { errorEvent, queue, limiter = commandLimiter } = {}) {
  socket.on(event, (...args) => {
    // emit(event, ack) без даних: перший аргумент — уже ack.
    const ack = args.find((a) => typeof a === "function");
    const payload = typeof args[0] === "function" ? undefined : args[0];
    const fail = (code, message) => {
      const result = { success: false, code, message };
      if (ack) ack(result);
      else if (errorEvent) socket.emit(errorEvent, result);
    };

    const run = async () => {
      try {
        if (!isPayload(payload)) return fail("INVALID_PAYLOAD", "Некоректний запит");
        const limit = COMMAND_LIMITS[event] ?? DEFAULT_COMMAND_LIMIT;
        if (!(await limiter.allow(`${socket.data.userId}:${event}`, limit))) {
          return fail("RATE_LIMITED", "Забагато запитів. Зачекайте трохи");
        }
        await handler(payload, ack);
      } catch (err) {
        logger.error(`${event}: ${err.message}`, { stack: err.stack });
        fail("INTERNAL_ERROR", "Внутрішня помилка сервера");
      }
    };

    return queue ? queue(run) : run();
  });
}

/** io.use: обмежує частоту підключень одного акаунта. */
export const connectionLimit = (limiter = commandLimiter) => async (socket, next) => {
  try {
    const allowed = await limiter.allow(`${socket.data.userId}:connect`, COMMAND_LIMITS.connect);
    next(allowed ? undefined : new Error("RATE_LIMITED"));
  } catch (err) {
    logger.warn(`connectionLimit: ${err.message}`);
    next(new Error("SERVER_UNAVAILABLE"));
  }
};
