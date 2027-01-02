import test from "node:test";
import assert from "node:assert/strict";
import crypto from "node:crypto";
import { PasswordProvider } from "../src/providers/password.provider.js";
import { passwordProblem } from "../src/modules/auth/domain/passwordPolicy.js";
import { buildHarness, seedUser } from "./helpers/fakes.js";

const legacy = (password) => `abcd:${crypto.scryptSync(password, "abcd", 64).toString("hex")}`;

test("новий формат хеша; старий ще перевіряється і потребує оновлення", async () => {
  const hash = await PasswordProvider.hash("correct horse");
  assert.match(hash, /^s2\$32768\$8\$3\$/);
  assert.equal(await PasswordProvider.verify("correct horse", hash), true);
  assert.equal(await PasswordProvider.verify("wrong horse!", hash), false);
  assert.equal(PasswordProvider.needsRehash(hash), false);
  assert.equal(await PasswordProvider.verify("old1234", legacy("old1234")), true);
  assert.equal(PasswordProvider.needsRehash(legacy("old1234")), true);
});

test("правила нового пароля", () => {
  for (const bad of ["short", "qwertyuiop", "aaaaaaaaaaaa", "Bohdanko2024", "x".repeat(129)]) {
    assert.ok(passwordProblem(bad, "bohdanko"), bad);
  }
  assert.equal(passwordProblem("три білі коні", "bohdanko"), null);
});

test("перебір з чужих адрес не блокує довірений пристрій власника", async () => {
  const h = buildHarness();
  await seedUser(h);
  const login = (password, ip, deviceToken) =>
    h.service.loginOrStartRegistration({ login: "alice", password, ip, deviceToken });
  const { deviceToken } = await login("secret-pass-1", "1.1.1.1");
  for (let i = 0; i < 200; i += 1) await login("wrong-guess-00", `10.0.${i % 50}.1`).catch(() => {});

  await assert.rejects(login("secret-pass-1", "1.1.1.1"), { statusCode: 429 });
  await assert.rejects(login("secret-pass-1", "1.1.1.1", "forged.token"), { statusCode: 429 });
  assert.ok((await login("secret-pass-1", "1.1.1.1", deviceToken)).accessToken);
});
