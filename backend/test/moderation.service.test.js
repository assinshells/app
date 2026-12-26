import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { connectTestRedis, skipRedis } from "./helpers/infra.js";

let redisMod;
let createModerationService;
const LINKS = "http://aaa.com http://bbb.com http://ccc.com";

before(async () => {
  if (skipRedis) return;
  redisMod = await connectTestRedis();
  ({ createModerationService } = await import("../src/moderation/moderation.service.js"));
});
after(async () => {
  if (redisMod) await redisMod.disconnectRedis();
});

test("3 порушення за вікно вмикають мут; стан спільний для 'інстансів'", { skip: skipRedis }, async () => {
  const instanceA = createModerationService(redisMod.redisClient);
  const instanceB = createModerationService(redisMod.redisClient);

  await assert.rejects(instanceA.check({ userId: 1, text: LINKS }), { code: "SPAM_LINKS_DETECTED" });
  await assert.rejects(instanceB.check({ userId: 1, text: LINKS }), { code: "SPAM_LINKS_DETECTED" });
  await assert.rejects(instanceA.check({ userId: 1, text: LINKS }), { code: "SPAM_LINKS_DETECTED" });

  // четверте — вже мут, і його бачить інший інстанс
  await assert.rejects(instanceB.check({ userId: 1, text: "привіт" }), { code: "MUTED" });
  await assert.rejects(instanceA.assertNotMuted(1), { code: "MUTED" });
  // інший користувач не зачеплений
  await instanceA.check({ userId: 2, text: "привіт" });
});

test("дублі поспіль детектуються між інстансами", { skip: skipRedis }, async () => {
  const a = createModerationService(redisMod.redisClient);
  const b = createModerationService(redisMod.redisClient);

  await a.check({ userId: 3, text: "однаковий текст" });
  await b.check({ userId: 3, text: "однаковий текст" });
  await assert.rejects(a.check({ userId: 3, text: "однаковий текст" }), { code: "SPAM_DUPLICATE_DETECTED" });
});

test("forget скидає мут", { skip: skipRedis }, async () => {
  const svc = createModerationService(redisMod.redisClient);
  for (let i = 0; i < 3; i += 1) {
    await assert.rejects(svc.check({ userId: 4, text: LINKS }));
  }
  await assert.rejects(svc.assertNotMuted(4), { code: "MUTED" });
  await svc.forget(4);
  await svc.assertNotMuted(4);
});

test("fail-open: при збої Redis автомодерація не блокує повідомлення", async () => {
  const mod = await import("../src/moderation/moderation.service.js");
  const broken = {
    get: async () => { throw new Error("down"); },
    set: async () => { throw new Error("down"); },
    del: async () => { throw new Error("down"); },
  };
  const svc = mod.createModerationService(broken);
  await svc.assertNotMuted(1);
  await svc.check({ userId: 1, text: "нормальний текст" });
});
