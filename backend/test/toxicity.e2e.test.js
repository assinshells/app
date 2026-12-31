import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { io as connectClient } from "socket.io-client";
import { createTempDatabase, connectTestRedis, skipPg, skipRedis, TEST_REDIS_URL, sleep } from "./helpers/infra.js";

const SERVER = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../src/server.js");
const BASE = "http://127.0.0.1:3917";
const skip = skipPg || skipRedis;
let db, redisMod, child;
let logs = "";
const sockets = [];

const call = (url, body, headers = {}) =>
  fetch(BASE + url, { method: "POST", headers: { "content-type": "application/json", ...headers }, body: JSON.stringify(body) });
const cookies = (res) => res.headers.getSetCookie().map((c) => c.split(";")[0]).join("; ");

async function open(name) {
  const login = await call("/api/auth/login", { login: name, password: "secret1" });
  const res = await call("/api/auth/register", { noEmail: true }, { cookie: cookies(login) });
  const { accessToken, ...rest } = await res.json();
  assert.ok(accessToken, `${name}: ${login.status}/${res.status} ${JSON.stringify(rest)}`);
  const sock = connectClient(BASE, { auth: { token: accessToken }, transports: ["websocket"], reconnection: false });
  sockets.push(sock);
  await new Promise((resolve, reject) => { sock.once("connect", resolve); sock.once("connect_error", reject); });
  const seen = [];
  sock.on("message:new", (m) => seen.push(m));
  return { sock, seen, ask: (event, data) => sock.timeout(3000).emitWithAck(event, data) };
}

before(async () => {
  if (skip) return;
  redisMod = await connectTestRedis();
  // ліміт реєстрацій з одного IP переживає прогони
  await redisMod.redisClient.del("reg_start_ip:127.0.0.1");
  db = await createTempDatabase();
  const url = new URL(process.env.TEST_DATABASE_URL);
  url.pathname = `/${db.name}`;
  child = spawn(process.execPath, [SERVER], {
    env: {
      PATH: process.env.PATH, NODE_ENV: "development", PORT: "3917",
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
  sockets.forEach((s) => s.disconnect());
  child.kill("SIGKILL");
  await db.drop();
  await redisMod.disconnectRedis();
});

test("три Strike: два попередження, потім «Бєспрєдєл»; бан модератора обнуляє; команди", { skip }, async () => {
  const boss = await open("boss");
  const usr = await open("vasya");
  await db.pool.query("UPDATE users SET role = 'admin' WHERE login = 'boss'");
  await boss.ask("room:join", { room: "kyiv" });
  await usr.ask("room:join", { room: "kyiv" });
  const send = (text) => usr.ask("message:send", { text });

  assert.match((await send("бля")).message, /Попередження 1/);
  // бан модератора обнуляє лічильник
  assert.equal((await boss.ask("mod:ban", { login: "vasya" })).success, true);
  await boss.ask("mod:unban", { login: "vasya" });
  await usr.ask("room:join", { room: "kyiv" });

  assert.match((await send("бля")).message, /Попередження 1/);
  assert.match((await send("бля")).message, /Попередження 2/);
  assert.match((await send("бля")).message, /Бєспрєдєл/);
  await sleep(300);
  assert.equal(boss.seen.some((m) => m.text === "бля"), false);
  const last = boss.seen.at(-1);
  assert.match(last.text, /^@vasya Я третій раз не повторюю\.$/);
  assert.equal(last.isModerator, true);
  assert.equal(last.isBot, true);
  const moved = await usr.ask("room:join", { room: "kyiv" });
  assert.equal(moved.room, "bespredel");
  assert.match(moved.messages.at(-1).text, /третій раз/);
  // у «Бєспрєдєлі» мат дозволений
  await sleep(800);
  assert.equal((await send("бля")).success, true);

  await boss.ask("message:send", { text: "!фільтр бот Дід_Панас" });
  await boss.ask("message:send", { text: "!фільтр додати провокації крипт*" });
  await boss.ask("room:join", { room: "lviv" });
  const other = await open("petro");
  await other.ask("room:join", { room: "lviv" });
  assert.equal((await other.ask("message:send", { text: "купуйте крипту" })).code, "TOXIC_MESSAGE");
  await sleep(300);
  assert.match(other.seen.at(-1).text, /Дід_Панас/);
  assert.equal(other.seen.at(-1).author, "Дід_Панас");
});
