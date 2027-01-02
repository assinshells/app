import { redisClient } from "../config/redis.js";

const PENDING_TTL_S = 30;
const DONE_TTL_S = 600;
const VALID_ID = /^[A-Za-z0-9-]{8,64}$/;

/**
 * Повтор тієї самої відправки (клієнт не дочекався ack) не створює друге
 * повідомлення. task() повертає відповідь для ack; невдача звільняє id.
 */
export async function sendOnce(userId, clientMessageId, task) {
  if (typeof clientMessageId !== "string" || !VALID_ID.test(clientMessageId)) return task();

  const key = `sent:${userId}:${clientMessageId}`;
  const previous = await redisClient.set(key, "pending", { NX: true, GET: true, EX: PENDING_TTL_S });
  if (previous === "done") return { success: true, duplicate: true };
  if (previous) {
    return { success: false, code: "SEND_IN_PROGRESS", message: "Повідомлення ще надсилається" };
  }

  let result;
  try {
    result = await task();
  } catch (err) {
    await redisClient.del(key);
    throw err;
  }
  if (result.success) await redisClient.set(key, "done", { EX: DONE_TTL_S });
  else await redisClient.del(key);
  return result;
}
