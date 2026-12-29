import test from "node:test";
import assert from "node:assert/strict";
import { createAntiSpam } from "../src/services/antispam.service.js";
import { normalize, isSimilar, checkLinks } from "../src/services/antispam.rules.js";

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
