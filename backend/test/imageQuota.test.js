import { test } from "node:test";
import assert from "node:assert/strict";
import { createClient } from "redis";
import { skipRedis, TEST_REDIS_URL } from "./helpers/infra.js";
import { createSendRoomMessage } from "../src/modules/messaging/application/sendRoomMessage.js";

test("квота: паралельні завантаження не перевищують ліміт, release повертає місце", { skip: skipRedis }, async () => {
  const { createImageQuota } = await import("../src/services/imageQuota.service.js");
  const redis = createClient({ url: TEST_REDIS_URL });
  await redis.connect();
  await redis.del("quota:image:777");
  const quota = createImageQuota({ redis, limitBytes: 1000 });

  const results = await Promise.allSettled(Array.from({ length: 10 }, () => quota.reserve(777, 300)));
  const accepted = results.filter((r) => r.status === "fulfilled");
  assert.equal(accepted.length, 3);
  assert.equal(results.find((r) => r.status === "rejected").reason.code, "IMAGE_QUOTA_EXCEEDED");
  assert.equal(Number(await redis.get("quota:image:777")), 900);
  assert.ok((await redis.pTTL("quota:image:777")) > 0);

  await accepted[0].value();
  await quota.reserve(777, 300);
  await redis.del("quota:image:777");
  await redis.quit();
});

test("невдале збереження повертає квоту; текст її не витрачає", async () => {
  const log = [];
  const content = (image) => ({ text: "", image });
  const run = (image) =>
    createSendRoomMessage({
      messages: {
        validate: () => content(image),
        sendMessage: async () => {
          throw new Error("db down");
        },
      },
      antiSpam: { assertAllowed: async () => {} },
      images: { sanitize: async (picture) => picture },
      imageQuota: {
        reserve: async (_user, bytes) => (log.push(`reserve ${bytes}`), async () => log.push("release")),
      },
    })(
      { author: { id: 1 }, room: "general" },
      { handleCommand: async () => false, moderate: async () => {}, publish: () => {} },
    );

  await assert.rejects(run({ size: 8 }), /db down/);
  await assert.rejects(run(null), /db down/);
  assert.deepEqual(log, ["reserve 8", "release"]);
});
