import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { io as connectClient } from "socket.io-client";
import { createTempDatabase, connectTestRedis, skipPg, skipRedis, TEST_REDIS_URL, sleep } from "./helpers/infra.js";

/** Бани: заслання в «Бєспрєдєл», закрита кімната, зняття обмежень. */
const SERVER = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../src/server.js");
const PORT = 3913;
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
const connect = (s) =>
  new Promise((resolve, reject) => {
    client = connectClient(BASE, { auth: { token: s.access }, transports: ["websocket"], reconnection: false });
    client.once("connect", () => resolve(client));
    client.once("connect_error", reject);
  });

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

test("бан і +бан: заслання, закрита кімната, зняття", { skip }, async () => {
  const register = async (name) => {
    const res = await call("/api/auth/login", { login: name, password: "secret-pass-1" });
    return session(await call("/api/auth/register", { noEmail: true }, { cookie: cookies(res) }));
  };
  const open = async (s) => {
    const sock = await connect(s);
    return { sock, ask: (event, data) => sock.timeout(3000).emitWithAck(event, data) };
  };
  const adm = await open(await register("boss"));
  const usr = await open(await register("vasya"));
  await db.pool.query("UPDATE users SET role = 'admin' WHERE login = 'boss'");
  await adm.ask("room:join", { room: "kyiv" });
  await usr.ask("room:join", { room: "kyiv" });

  assert.equal((await usr.ask("mod:ban", { login: "boss" })).success, false);
  assert.equal((await adm.ask("mod:ban", { login: "vasya", permanent: true })).success, true);
  assert.equal((await usr.ask("message:send", { text: "hi" })).code, "ROOM_REQUIRED");
  const during = await usr.ask("room:join", { room: "general" });
  assert.equal(during.room, "bespredel");
  assert.ok(during.blocked.until > Date.now());

  await db.pool.query("UPDATE room_bans SET until = NOW() - INTERVAL '1 second'");
  assert.equal((await usr.ask("room:join", { room: "general" })).room, "general");
  const after = await usr.ask("room:join", { room: "kyiv" });
  assert.equal(after.room, "bespredel");
  assert.equal(after.blocked.permanent, true);

  await adm.ask("mod:unban", { login: "vasya" });
  assert.equal((await usr.ask("room:join", { room: "kyiv" })).room, "kyiv");
  adm.sock.disconnect();
  usr.sock.disconnect();
});
