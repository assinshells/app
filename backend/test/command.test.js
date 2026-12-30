import { test } from "node:test";
import assert from "node:assert/strict";
import { EventEmitter } from "node:events";
import { onCommand, createQueue } from "../src/sockets/command.js";
import { createRateLimiter } from "../src/services/rateLimiter.js";
import { skipRedis, TEST_REDIS_URL, sleep } from "./helpers/infra.js";

const fakeSocket = () => Object.assign(new EventEmitter(), { data: { userId: 1 } });
const send = (socket, event, payload) =>
  new Promise((ack) => EventEmitter.prototype.emit.call(socket, event, payload, ack));

test("команда: некоректний payload, ліміт і помилка обробника", async () => {
  const socket = fakeSocket();
  let calls = 0;
  let allowed = true;
  onCommand(socket, "x", async (payload, ack) => {
    calls += 1;
    if (payload === "boom") throw new Error("секрет");
    ack({ success: true });
  }, { limiter: { allow: async () => allowed } });

  assert.equal((await send(socket, "x", [1])).code, "INVALID_PAYLOAD");
  assert.equal((await send(socket, "x", 5)).code, "INVALID_PAYLOAD");
  assert.equal((await send(socket, "x", { a: 1 })).success, true);
  const failed = await send(socket, "x", "boom");
  assert.equal(failed.code, "INTERNAL_ERROR");
  assert.ok(!failed.message.includes("секрет"));
  allowed = false;
  assert.equal((await send(socket, "x", null)).code, "RATE_LIMITED");
  assert.equal(calls, 2);
});

test("черга зберігає порядок подій із пізнішими завданнями", async () => {
  const socket = fakeSocket();
  const queue = createQueue();
  const order = [];
  const slow = { allow: async () => (await sleep(30), true) };
  onCommand(socket, "join", async () => order.push("join"), { queue, limiter: slow });
  socket.emit("join", {});
  await queue(async () => order.push("disconnect"));
  assert.deepEqual(order, ["join", "disconnect"]);
});

test("без ack відмова йде подією помилки", async () => {
  const socket = fakeSocket();
  const emitted = [];
  onCommand(socket, "y", async () => {}, { errorEvent: "y:error", limiter: { allow: async () => false } });
  const original = socket.emit.bind(socket);
  socket.emit = (event, data) => (event === "y:error" ? emitted.push(data) : original(event, data));
  socket.emit("y", {});
  await sleep(10);
  assert.equal(emitted[0].code, "RATE_LIMITED");
});

test("token bucket: burst, відмова, відновлення", { skip: skipRedis }, async () => {
  const { createClient } = await import("redis");
  const redis = createClient({ url: TEST_REDIS_URL });
  await redis.connect();
  await redis.del("rl:test:bucket");
  const limiter = createRateLimiter(redis);
  const limit = { burst: 3, refill: 10 };
  const results = await Promise.all(Array.from({ length: 10 }, () => limiter.allow("test:bucket", limit)));
  assert.equal(results.filter(Boolean).length, 3);
  await sleep(150);
  assert.equal(await limiter.allow("test:bucket", limit), true);
  await redis.quit();
});
