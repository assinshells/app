import test from "node:test";
import assert from "node:assert/strict";
import { createAntiSpam } from "../src/services/antispam.service.js";
import { normalize, isSimilar, checkLinks, similarityBands } from "../src/services/antispam.rules.js";

const fake = () => {
  const m = new Map();
  return {
    get: async (k) => m.get(k),
    set: async (k, v, o) => (o?.NX && m.has(k) ? null : (m.set(k, v), "OK")),
    del: async (k) => m.delete(k),
    incr: async (k) => (m.set(k, (m.get(k) ?? 0) + 1), m.get(k)),
    lPush: async (k, v) => m.set(k, [v, ...(m.get(k) ?? [])]),
    lTrim: async (k, a, b) => m.set(k, m.get(k).slice(a, b + 1)),
    lRange: async (k) => m.get(k) ?? [],
    pExpire: async () => {},
    hSet: async (k, f, v) => m.set(k, { ...(m.get(k) ?? {}), [f]: v }),
    hGetAll: async (k) => ({ ...(m.get(k) ?? {}) }),
    hDel: async (k, fields) => fields.forEach((f) => delete m.get(k)[f]),
  };
};

test("схожі повідомлення", () => {
  for (const s of ["ПРИВЕТ ВСЕМ!!!", "Привет всем!!!!!!!!!", "Приииивет всем"]) {
    assert.ok(isSimilar(normalize(s), normalize("Привет всем!!!")), s);
  }
});

test("посилання", () => {
  assert.equal(checkLinks("https://google.com/a"), null);
  assert.equal(checkLinks("зайди на g00gle.com"), "LINK_PHISHING");
  assert.equal(checkLinks("a.com b.com c.com"), "TOO_MANY_LINKS");
});

test("дублікати, копії та паралельний флуд", async () => {
  let t = 0;
  const spam = createAntiSpam(fake(), () => t);
  const send = (userId, text) => spam.assertAllowed({ userId, scope: "general", text });
  await send(1, "Привет всем!!!");
  t += 1000;
  await assert.rejects(send(1, "ПРИВЕТ ВСЕМ"), { code: "DUPLICATE" });

  const ad = "Заработок без вложений, пишите мне в личку";
  await send(2, ad);
  await send(3, ad);
  await assert.rejects(send(4, `${ad}!!!`), { code: "COPY_SPAM" });

  const results = await Promise.allSettled([send(5, "раз"), send(5, "два"), send(5, "три")]);
  assert.equal(results.filter((r) => r.status === "fulfilled").length, 1);
});

test("корзини знаходять схожі тексти й майже не зводять різні", () => {
  // детермінований генератор: тест не «миготить»
  let seed = 42;
  const random = (n) => (seed = (Math.imul(seed, 1103515245) + 12345) >>> 0) % n;
  const word = () => Array.from({ length: 3 + random(6) }, () => "абвгдежзиклмнопрстуфхцчш"[random(24)]).join("");
  const phrase = () => Array.from({ length: 6 + random(20) }, word).join(" ");
  const share = (a, b) => similarityBands(a).some((x) => new Set(similarityBands(b)).has(x));

  let similar = 0;
  let found = 0;
  let collisions = 0;
  for (let i = 0; i < 1500; i++) {
    const original = phrase();
    const edited = `${original} ${word()}`;
    if (isSimilar(original, edited)) {
      similar += 1;
      if (share(original, edited)) found += 1;
    }
    if (share(original, phrase())) collisions += 1;
  }
  assert.ok(similar > 500, `схожих пар ${similar}`);
  assert.ok(found / similar > 0.99, `знайдено ${found}/${similar}`);
  assert.ok(collisions < 45, `різні тексти в одній корзині: ${collisions}`);
});

test("копії помічаються і після тисяч інших повідомлень; старі записи прибираються", async () => {
  let t = 0;
  const spam = createAntiSpam(fake(), () => t);
  const send = (userId, text) => spam.assertAllowed({ userId, scope: "general", text });
  const ad = "Заробіток без вкладень, пишіть мені в особисті";
  await send(1, ad);
  await send(2, ad);
  let seed = 3;
  const letter = () => "абвгдежзиклмнопрстуфхцчш"[(seed = (Math.imul(seed, 1103515245) + 12345) >>> 8) % 24];
  const unique = () => Array.from({ length: 8 }, () => Array.from({ length: 5 }, letter).join("")).join(" ");
  for (let i = 0; i < 1000; i++) await send(1000 + i, unique());
  await assert.rejects(send(3, ad), { code: "COPY_SPAM" });
  t += 61_000;
  await send(4, ad);
});
