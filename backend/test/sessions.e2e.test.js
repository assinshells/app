import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { io as connectClient } from "socket.io-client";
import { createTempDatabase, connectTestRedis, skipPg, skipRedis, TEST_REDIS_URL, sleep } from "./helpers/infra.js";

/** Регресії: відкликання сесій при зміні пароля; помилка БД не зупиняє процес. */
const SERVER = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../src/server.js");
const PORT = 3911;
const BASE = `http://127.0.0.1:${PORT}`;
const skip = skipPg || skipRedis;
let db, redisMod, child, client;
let logs = "";

const call = (url, body, headers = {}) =>
  fetch(BASE + url, {
    method: body ? "POST" : "GET",
    headers: { "content-type": "application/json", ...headers },
    body: body && JSON.stringify(body),
  });
const cookies = (res) => res.headers.getSetCookie().map((c) => c.split(";")[0]).join("; ");
const session = async (res) => {
  const json = await res.json();
  return { access: json.accessToken, csrf: json.csrfToken, cookie: cookies(res) };
};
const refresh = (s) => call("/api/auth/refresh", {}, { cookie: s.cookie, "x-csrf-token": s.csrf });
const me = (s) => call("/api/auth/me", null, { authorization: `Bearer ${s.access}` });
const connect = (s) =>
  new Promise((resolve, reject) => {
    client = connectClient(BASE, { auth: { token: s.access }, transports: ["websocket"], reconnection: false });
    client.once("connect", () => resolve(client));
    client.once("connect_error", reject);
  });
const lastOtp = async () => {
  await sleep(200);
  return [...logs.matchAll(/: (\d{6}) \(/g)].at(-1)?.[1];
};

before(async () => {
  if (skip) return;
  redisMod = await connectTestRedis();
  db = await createTempDatabase();
  const url = new URL(process.env.TEST_DATABASE_URL);
  url.pathname = `/${db.name}`;
  child = spawn(process.execPath, [SERVER], {
    env: {
      PATH: process.env.PATH, NODE_ENV: "development", PORT: String(PORT),
      CLIENT_URL: "http://localhost:5173", DATABASE_URL: url.toString(), REDIS_URL: TEST_REDIS_URL,
      JWT_ACCESS_SECRET: "s-access", JWT_REFRESH_SECRET: "s-refresh", CAPTCHA_ENABLED: "false",
      // Лічильники OTP за userId переживають тимчасову БД у спільному Redis.
      OTP_MAX_SENDS_PER_HOUR: "1000",
    },
    stdio: ["ignore", "pipe", "pipe"],
  });
  child.stdout.on("data", (d) => (logs += d));
  child.stderr.on("data", (d) => (logs += d));
  for (let i = 0; i < 100; i += 1) {
    if ((await fetch(`${BASE}/ready`).catch(() => null))?.ok) return;
    await sleep(200);
  }
  throw new Error(logs);
});

after(async () => {
  if (skip) return;
  client?.disconnect();
  child.kill("SIGKILL");
  await db.drop();
  await redisMod.disconnectRedis();
});

test("зміна та скидання пароля відкликають старі сесії", { skip }, async () => {
  const login = await call("/api/auth/login", { login: "carol", password: "secret-pass-1" });
  const first = await session(await call("/api/auth/register", { noEmail: true }, { cookie: cookies(login) }));
  await db.pool.query("UPDATE users SET email = 'c@x.io' WHERE login = 'carol'");

  // зміна з налаштувань: старе мертве, поточний пристрій отримує нову пару
  let socket = await connect(first);
  let revoked = false;
  socket.on("session:revoked", () => (revoked = true));
  const auth = { authorization: `Bearer ${first.access}`, cookie: first.cookie, "x-csrf-token": first.csrf };
  assert.equal((await call("/api/auth/password-change/request", {}, auth)).status, 200);
  const changed = await call(
    "/api/auth/password-change/confirm",
    { otpCode: await lastOtp(), password: "new-pass-word-1", confirmPassword: "new-pass-word-1" },
    auth,
  );
  assert.equal(changed.status, 200);
  const second = await session(changed);
  await sleep(200);
  assert.equal(revoked, true);
  assert.equal(socket.connected, false);
  assert.equal((await me(first)).status, 401);
  assert.equal((await refresh(first)).status, 401);
  await assert.rejects(connect(first));
  assert.equal((await me(second)).status, 200);

  // скидання забутого пароля: відкликаються всі
  socket = await connect(second);
  await call("/api/auth/forgot-password", { email: "c@x.io" });
  const verified = await (await call("/api/auth/verify-otp", { email: "c@x.io", otpCode: await lastOtp() })).json();
  const reset = await call("/api/auth/reset-password", {
    verifiedToken: verified.verifiedToken, password: "new-pass-word-2", confirmPassword: "new-pass-word-2",
  });
  assert.deepEqual(await reset.json(), { success: true });
  await sleep(200);
  assert.equal(socket.connected, false);
  assert.equal((await me(second)).status, 401);
  assert.equal((await refresh(second)).status, 401);
});

test("помилка БД у message:send не зупиняє сервер і не витікає клієнту", { skip }, async () => {
  const s = await session(await call("/api/auth/login", { login: "carol", password: "new-pass-word-2" }));
  const socket = await connect(s);
  await socket.timeout(3000).emitWithAck("room:join", "general");
  await db.pool.query("ALTER TABLE messages RENAME TO messages_off");
  const failed = await socket.timeout(3000).emitWithAck("message:send", { text: "hello" });
  assert.equal(failed.code, "INTERNAL_ERROR");
  assert.doesNotMatch(failed.message, /messages/);
  await db.pool.query("ALTER TABLE messages_off RENAME TO messages");
  assert.equal(child.exitCode, null);
  await new Promise((r) => setTimeout(r, 800)); // cooldown антиспаму
  assert.equal((await socket.timeout(3000).emitWithAck("message:send", { text: "again" })).success, true);
});

test("publish при закритому Redis не відхиляється", { skip }, async () => {
  const { redisClient } = redisMod;
  await redisClient.quit();
  assert.equal(await redisClient.publish("x", "y"), 0);
  await redisClient.connect();
});

test("антиспам відхиляє часті повідомлення; старих маршрутів модерації немає", { skip }, async () => {
  const s = await session(await call("/api/auth/login", { login: "carol", password: "new-pass-word-2" }));
  const socket = await connect(s);
  await socket.timeout(3000).emitWithAck("room:join", "general");
  const send = () => socket.timeout(3000).emitWithAck("message:send", { text: "Херсон" });
  await send();
  assert.equal((await send()).code, "TOO_FAST");
  assert.equal((await call("/api/roles/assign", {})).status, 404);
  assert.equal((await call("/api/moderation/kick", {})).status, 404);
});
