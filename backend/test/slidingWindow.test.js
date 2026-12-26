import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { connectTestRedis, skipRedis, sleep } from "./helpers/infra.js";

let redisMod;
let createSlidingWindowLimiter;

before(async () => {
  if (skipRedis) return;
  redisMod = await connectTestRedis();
  ({ createSlidingWindowLimiter } = await import("../src/providers/slidingWindow.provider.js"));
});
after(async () => {
  if (redisMod) await redisMod.disconnectRedis();
});

test("пропускає до max запитів і блокує наступний з retryAfterMs", { skip: skipRedis }, async () => {
  const limiter = createSlidingWindowLimiter(redisMod.redisClient);
  const opts = { windowMs: 1000, max: 3 };

  for (let i = 0; i < 3; i += 1) {
    assert.equal((await limiter.consume("rl:test:a", opts)).limited, false);
  }
  const blocked = await limiter.consume("rl:test:a", opts);
  assert.equal(blocked.limited, true);
  assert.ok(blocked.retryAfterMs > 0 && blocked.retryAfterMs <= 1000);
});

test("вікно ковзне: слот звільняється після windowMs", { skip: skipRedis }, async () => {
  const limiter = createSlidingWindowLimiter(redisMod.redisClient);
  const opts = { windowMs: 300, max: 1 };

  assert.equal((await limiter.consume("rl:test:b", opts)).limited, false);
  assert.equal((await limiter.consume("rl:test:b", opts)).limited, true);
  await sleep(350);
  assert.equal((await limiter.consume("rl:test:b", opts)).limited, false);
});

test("ключі незалежні, а паралельні виклики не перевищують max (атомарність)", { skip: skipRedis }, async () => {
  const limiter = createSlidingWindowLimiter(redisMod.redisClient);
  const opts = { windowMs: 2000, max: 5 };

  const results = await Promise.all(
    Array.from({ length: 20 }, () => limiter.consume("rl:test:c", opts)),
  );
  assert.equal(results.filter((r) => !r.limited).length, 5);
  assert.equal((await limiter.consume("rl:test:other", opts)).limited, false);
});

test("fail-open: при збої Redis запит пропускається", async () => {
  const { createSlidingWindowLimiter } = await import("../src/providers/slidingWindow.provider.js");
  const broken = { eval: async () => { throw new Error("redis down"); } };
  const limiter = createSlidingWindowLimiter(broken);
  assert.deepEqual(await limiter.consume("rl:x", { windowMs: 1000, max: 1 }), {
    limited: false,
    retryAfterMs: 0,
  });
});
