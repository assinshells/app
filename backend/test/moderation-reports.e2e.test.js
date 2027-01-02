import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { io as connectClient } from "socket.io-client";
import { createClient } from "redis";
import sharp from "sharp";
import { createTempDatabase, skipPg, skipRedis, TEST_REDIS_URL, sleep } from "./helpers/infra.js";

/** Видалення повідомлень, скарги, черга й журнал — на запущеному сервері. */
const SERVER = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../src/server.js");
const PORT = 3918;
const BASE = `http://127.0.0.1:${PORT}`;
const REDIS_URL = `${String(TEST_REDIS_URL).replace(/\/\d*$/, "")}/8`;
const skip = skipPg || skipRedis;
let db, child;
let logs = "";
const users = {};

const call = async (method, url, who, body) => {
  const res = await fetch(BASE + url, {
    method,
    headers: {
      "content-type": "application/json",
      ...(who && { authorization: `Bearer ${users[who].token}` }),
    },
    body: body && JSON.stringify(body),
  });
  const isJson = res.headers.get("content-type")?.includes("json");
  return { status: res.status, body: isJson ? await res.json() : null };
};

const join = async (login) => {
  const cookies = (r) => r.headers.getSetCookie().map((c) => c.split(";")[0]).join("; ");
  const post = (url, body, headers) =>
    fetch(BASE + url, { method: "POST", headers: { "content-type": "application/json", ...headers }, body: JSON.stringify(body) });
  const started = await post("/api/auth/login", { login, password: "secret-pass-1" });
  const done = await post("/api/auth/register", { noEmail: true }, { cookie: cookies(started) });
  const token = (await done.json()).accessToken;
  const socket = connectClient(BASE, { auth: { token }, transports: ["websocket"] });
  const events = [];
  socket.onAny((event, payload) => events.push({ event, payload }));
  await new Promise((resolve, reject) => {
    socket.once("connect", resolve);
    socket.once("connect_error", reject);
  });
  users[login] = { token, socket, events };
  await ask(login, "room:join", { room: "general" });
};
const ask = (who, event, payload) => users[who].socket.timeout(3000).emitWithAck(event, payload);
const got = (who, event) => users[who].events.filter((e) => e.event === event).map((e) => e.payload);

/** Надсилає повідомлення в кімнату й повертає його id. */
const say = async (who, text, extra) => {
  await sleep(1100); // антиспам
  assert.equal((await ask(who, "message:send", { text, ...extra })).success, true, text);
  await sleep(150);
  return got(who, "message:new").findLast((m) => m.author === who).id;
};
const history = async (who) =>
  (await ask(who, "room:join", { room: "general" })).messages;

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
      JWT_ACCESS_SECRET: "m-access", JWT_REFRESH_SECRET: "m-refresh", CAPTCHA_ENABLED: "false",
      RATE_LIMIT_LOGIN_MAX: "1000", RATE_LIMIT_REGISTER_MAX: "1000",
    },
    stdio: ["ignore", "pipe", "pipe"],
  });
  child.stdout.on("data", (d) => (logs += d));
  child.stderr.on("data", (d) => (logs += d));
  for (let i = 0; i < 100; i += 1) {
    if ((await fetch(`${BASE}/ready`).catch(() => null))?.ok) break;
    await sleep(200);
  }
  for (const login of ["author", "victim", "moder", "chief"]) await join(login);
  await db.pool.query("UPDATE users SET role = 'moderator' WHERE login = 'moder'");
  await db.pool.query("UPDATE users SET role = 'admin' WHERE login = 'chief'");
});

after(async () => {
  if (skip) return;
  Object.values(users).forEach((u) => u.socket.disconnect());
  child.kill("SIGKILL");
  await db.drop();
});

test("видалення: своє — 15 хв, модератор — будь-яке; текст і картинка зникають", { skip }, async () => {
  const image = await sharp({ create: { width: 8, height: 8, channels: 3, background: "#369" } }).png().toBuffer();
  const id = await say("author", "delete me", { image });
  const { image_id: imageId } = (await db.pool.query("SELECT image_id FROM messages WHERE id = $1", [id])).rows[0];

  assert.equal((await call("DELETE", `/api/messages/${id}`, "victim")).status, 403);
  assert.equal((await call("DELETE", `/api/messages/${id}`, "author")).status, 200);
  await sleep(150);
  assert.deepEqual(got("victim", "message:deleted"), [{ id, room: "general" }]);
  const seen = (await history("victim")).find((m) => m.id === id);
  assert.deepEqual([seen.deleted, seen.text, seen.image], [true, "", null]);
  assert.equal((await call("GET", `/api/images/${imageId}`, "victim")).status, 404);

  const old = await say("author", "old words");
  await db.pool.query("UPDATE messages SET created_at = NOW() - INTERVAL '16 minutes' WHERE id = $1", [old]);
  assert.equal((await call("DELETE", `/api/messages/${old}`, "author")).status, 403);
  assert.equal((await call("DELETE", `/api/messages/${old}`, "moder")).status, 200);
});

test("скарга на повідомлення: черга лише для адмінів, видалення за скаргою, журнал", { skip }, async () => {
  const id = await say("author", "rude words");
  const report = (who, body) => call("POST", "/api/reports", who, { type: "message", id, reason: "abuse", ...body });
  assert.equal((await report("author")).status, 404); // на себе не можна
  assert.equal((await report("victim", { reason: "nonsense" })).status, 400);
  assert.equal((await report("victim", { comment: "образа" })).body.duplicate, false);
  assert.equal((await report("victim")).body.duplicate, true);

  for (const who of ["victim", "moder"]) {
    assert.equal((await call("GET", "/api/moderation/reports", who)).status, 403);
    assert.equal((await call("GET", "/api/moderation/log", who)).status, 403);
  }
  const [open] = (await call("GET", "/api/moderation/reports", "chief")).body.reports;
  assert.deepEqual([open.target, open.reporter, open.snapshot_text], ["author", "victim", "rude words"]);

  const resolve = () => call("POST", `/api/moderation/reports/${open.id}/resolve`, "chief", { action: "delete" });
  assert.equal((await resolve()).status, 200);
  assert.equal((await resolve()).status, 409);
  assert.equal((await history("victim")).find((m) => m.id === id).deleted, true);

  const { actions } = (await call("GET", "/api/moderation/log", "chief")).body;
  const names = actions.map((a) => a.action);
  assert.ok(names.includes("report:delete") && names.includes("message:delete"), names.join());
});

test("особисті: скаржиться лише одержувач; адмін чужу переписку без скарги не чіпає", { skip }, async () => {
  await sleep(1100);
  assert.equal((await ask("author", "dm:send", { to: "victim", text: "private threat" })).success, true);
  await sleep(150);
  const { id } = got("victim", "dm:new").at(-1);
  const report = (who) => call("POST", "/api/reports", who, { type: "dm", id, reason: "minor" });

  assert.equal((await report("moder")).status, 404);
  assert.equal((await call("DELETE", `/api/messages/dm/${id}`, "chief")).status, 403);
  assert.equal((await report("victim")).status, 201);
  const [open] = (await call("GET", "/api/moderation/reports", "chief")).body.reports;
  assert.equal(open.snapshot_text, "private threat");
  await call("POST", `/api/moderation/reports/${open.id}/resolve`, "chief", { action: "delete" });
  await sleep(150);
  assert.deepEqual(got("victim", "dm:message-deleted"), [{ id, login: "author" }]);
  assert.deepEqual(got("author", "dm:message-deleted"), [{ id, login: "victim" }]);
  const opened = await ask("victim", "dm:open", { login: "author" });
  assert.deepEqual([opened.messages.at(-1).deleted, opened.messages.at(-1).text], [true, ""]);
});

test("скарга на профіль і ручний бан потрапляють у журнал", { skip }, async () => {
  assert.equal((await call("POST", "/api/reports", "victim", { type: "profile", login: "author", reason: "spam" })).status, 201);
  assert.equal((await ask("moder", "mod:ban", { login: "author" })).success, true);
  await sleep(150);
  const { actions } = (await call("GET", "/api/moderation/log", "chief")).body;
  assert.ok(actions.some((a) => a.action === "mod:ban" && a.actor === "moder" && a.target === "author"));
});
