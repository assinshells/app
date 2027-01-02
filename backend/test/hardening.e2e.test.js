import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { io as connectClient } from "socket.io-client";
import { createClient } from "redis";
import sharp from "sharp";
import crypto from "node:crypto";
import { createTempDatabase, skipPg, skipRedis, TEST_REDIS_URL, sleep } from "./helpers/infra.js";

/** Регресії: ліміти OTP, перебір email, життя сокета разом із сесією. */
const SERVER = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../src/server.js");
const PORT = 3917;
const BASE = `http://127.0.0.1:${PORT}`;
const TTL_S = 4;
const skip = skipPg || skipRedis;
let db, child;
// Окрема Redis-БД: лічильники OTP не перетинаються з іншими тестами.
const REDIS_URL = `${String(TEST_REDIS_URL).replace(/\/\d*$/, "")}/7`;
let logs = "";
const sockets = [];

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
const auth = (s) => ({ authorization: `Bearer ${s.access}`, cookie: s.cookie, "x-csrf-token": s.csrf });
const register = async (login) => {
  const started = await call("/api/auth/login", { login, password: "secret-pass-1" });
  return session(await call("/api/auth/register", { noEmail: true }, { cookie: cookies(started) }));
};
const signIn = async (login) => session(await call("/api/auth/login", { login, password: "secret-pass-1" }));
const refresh = (s) => call("/api/auth/refresh", {}, { cookie: s.cookie, "x-csrf-token": s.csrf });
const connect = (s) =>
  new Promise((resolve, reject) => {
    const socket = connectClient(BASE, { auth: { token: s.access }, transports: ["websocket"], reconnection: false });
    sockets.push(socket);
    socket.once("connect", () => resolve(socket));
    socket.once("connect_error", reject);
  });

before(async () => {
  if (skip) return;
  const redis = createClient({ url: REDIS_URL });
  await redis.connect();
  await redis.flushDb();
  await redis.quit();
  db = await createTempDatabase();
  const url = new URL(process.env.TEST_DATABASE_URL);
  url.pathname = `/${db.name}`;
  child = spawn(process.execPath, [SERVER], {
    env: {
      PATH: process.env.PATH, NODE_ENV: "development", PORT: String(PORT),
      CLIENT_URL: "http://localhost:5173", DATABASE_URL: url.toString(), REDIS_URL,
      JWT_ACCESS_SECRET: "s-access", JWT_REFRESH_SECRET: "s-refresh", CAPTCHA_ENABLED: "false",
      JWT_ACCESS_EXPIRES_IN: `${TTL_S}s`,
      RATE_LIMIT_OTP_MAX: "1000", RATE_LIMIT_FORGOT_MAX: "1000",
      RATE_LIMIT_LOGIN_MAX: "1000", RATE_LIMIT_REGISTER_MAX: "1000",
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
  sockets.forEach((s) => s.disconnect());
  child.kill("SIGKILL");
  await db.drop();
});

test("OTP: новий код не скидає ліміти акаунта; відповіді не видають email", { skip }, async () => {
  await register("otpuser");
  await db.pool.query("UPDATE users SET email = 'o@x.io' WHERE login = 'otpuser'");
  const verify = async (email) => {
    const res = await call("/api/auth/verify-otp", { email, otpCode: "000000" });
    return [res.status, (await res.json()).error.code];
  };
  assert.deepEqual(await verify("o@x.io"), await verify("nobody@x.io"));

  for (let i = 0; i < 6; i += 1) {
    assert.equal((await call("/api/auth/forgot-password", { email: "o@x.io" })).status, 200);
    for (let j = 0; j < 4; j += 1) await verify("o@x.io");
  }
  await sleep(300);
  const codes = [...logs.matchAll(/: (\d{6}) \(/g)].map((m) => m[1]);
  assert.equal(codes.length, 3); // годинний ліміт листів
  // добовий ліміт перевірок вичерпано: навіть правильний код не приймається
  const res = await call("/api/auth/verify-otp", { email: "o@x.io", otpCode: codes.at(-1) });
  assert.equal(res.status, 400);
});

test("logout відкликає access, refresh і сокет цієї сесії", { skip }, async () => {
  const s = await register("leaver1");
  const socket = await connect(s);
  let revoked = false;
  socket.on("session:revoked", () => (revoked = true));
  assert.equal((await call("/api/auth/logout", {}, auth(s))).status, 200);
  await sleep(200);
  assert.equal(revoked, true);
  assert.equal(socket.connected, false);
  assert.equal((await call("/api/auth/me", null, auth(s))).status, 401);
  assert.equal((await refresh(s)).status, 401);
  await assert.rejects(connect(s));
  // новий вхід працює
  await connect(await signIn("leaver1"));
});

test("сокет без session:reauth розривається, коли токен прострочено", { skip }, async () => {
  const s = await register("expirer");
  const socket = await connect(s);
  let warned = false;
  let expired = false;
  socket.on("session:expiring", () => (warned = true));
  socket.on("session:expired", () => (expired = true));
  await sleep(TTL_S * 1000 + 500);
  assert.deepEqual([warned, expired, socket.connected], [true, true, false]);
});

test("session:reauth продовжує сокет лише токеном тієї ж сесії", { skip }, async () => {
  const s = await register("renewer");
  const other = await register("stranger");
  const socket = await connect(s);
  const reauth = async (token) => (await socket.timeout(3000).emitWithAck("session:reauth", { token })).success;
  assert.equal(await reauth(other.access), false);
  assert.equal(await reauth("garbage"), false);
  await sleep(2000);
  const next = await session(await refresh(s));
  assert.equal(await reauth(next.access), true);
  await sleep(2500); // перший токен уже мертвий
  assert.equal(socket.connected, true);
});

test("повтор із тим самим clientMessageId не створює дубль", { skip }, async () => {
  const s = await register("repeater");
  await register("listener");
  const socket = await connect(s);
  // Токен у цьому наборі живе лічені секунди — продовжуємо, як це робить клієнт.
  socket.on("session:expiring", async () => {
    const next = await session(await refresh(s));
    Object.assign(s, next);
    socket.emit("session:reauth", { token: next.access });
  });
  const ask = (event, payload) => socket.timeout(3000).emitWithAck(event, payload);
  await ask("room:join", { room: "general" });
  const count = async (table, text) =>
    (await db.pool.query(`SELECT count(*)::int AS n FROM ${table} WHERE text = $1`, [text])).rows[0].n;

  const room = { text: "once only", clientMessageId: "aaaaaaaa-room-0001" };
  assert.equal((await ask("message:send", room)).success, true);
  assert.equal((await ask("message:send", room)).duplicate, true);
  assert.equal(await count("messages", "once only"), 1);

  // відмова (антиспам) звільняє id: той самий запит пізніше проходить
  const next = { text: "second one", clientMessageId: "aaaaaaaa-room-0002" };
  assert.equal((await ask("message:send", next)).success, false);
  await sleep(1500);
  assert.equal((await ask("message:send", next)).success, true);

  await sleep(1500);
  const dm = { to: "listener", text: "private once", clientMessageId: "aaaaaaaa-dm-00001" };
  assert.equal((await ask("dm:send", dm)).success, true);
  assert.equal((await ask("dm:send", dm)).duplicate, true);
  assert.equal(await count("private_messages", "private once"), 1);
});

test("галерея: підставні байти відхиляються, фото перекодовується, мініатюра своя", { skip }, async () => {
  const s = await register("photographer");
  const upload = (image) =>
    call("/api/gallery", { image: image.toString("base64"), thumb: Buffer.from("ignored").toString("base64") }, auth(s));

  const junk = Buffer.concat([Buffer.from([0xff, 0xd8, 0xff]), Buffer.from("not an image")]);
  assert.equal((await upload(junk)).status, 400);

  const photo = await sharp({ create: { width: 900, height: 600, channels: 3, background: "#369" } }).jpeg().toBuffer();
  assert.equal((await upload(photo)).status, 201);
  const { rows } = await db.pool.query("SELECT * FROM user_gallery_photos");
  assert.equal(rows.length, 1);
  assert.equal(rows[0].mime, "image/webp");
});

test("вхід оновлює старий хеш і ставить cookie пристрою; ліміти лежать у Redis", { skip }, async () => {
  await register("oldtimer");
  const legacy = `abcd:${crypto.scryptSync("old123", "abcd", 64).toString("hex")}`;
  await db.pool.query("UPDATE users SET password_hash = $1 WHERE login = 'oldtimer'", [legacy]);

  const res = await call("/api/auth/login", { login: "oldtimer", password: "old123" });
  assert.equal(res.status, 200); // короткий старий пароль і далі підходить
  assert.match(res.headers.getSetCookie().join("\n"), /^device=[^;]+;.*HttpOnly/m);
  const { rows } = await db.pool.query("SELECT password_hash FROM users WHERE login = 'oldtimer'");
  assert.match(rows[0].password_hash, /^s2\$/);
  assert.equal((await call("/api/auth/login", { login: "oldtimer", password: "old123" })).status, 200);

  const redis = createClient({ url: REDIS_URL });
  await redis.connect();
  const keys = await redis.keys(`rl:${db.name}:login:*`);
  assert.equal(keys.length, 1);
  assert.ok((await redis.pTTL(keys[0])) > 0);
  await redis.quit();
});
