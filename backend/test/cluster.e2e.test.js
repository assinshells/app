import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import net from "node:net";
import path from "node:path";
import { fileURLToPath } from "node:url";
import jwt from "jsonwebtoken";
import { io as connectClient } from "socket.io-client";
import { createTempDatabase, connectTestRedis, skipPg, skipRedis, TEST_REDIS_URL, sleep } from "./helpers/infra.js";

/**
 * E2E: два РЕАЛЬНІ процеси `node src/server.js` (два інстанси backend) на
 * різних портах з одним PostgreSQL і одним Redis. Перевіряє зв'язку цілком:
 * автоміграції при старті, /ready, Redis adapter, спільний presence,
 * витіснення сесії між інстансами і graceful shutdown.
 */

const SERVER = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../src/server.js");
const SECRET = "e2e-access-secret";
const skip = skipPg || skipRedis;
const ROOM = "general";

let db;
const servers = [];
const clients = [];

const freePort = () =>
  new Promise((resolve) => {
    const s = net.createServer();
    s.listen(0, () => {
      const { port } = s.address();
      s.close(() => resolve(port));
    });
  });

async function startServer(port, databaseUrl) {
  const logs = [];
  const child = spawn(process.execPath, [SERVER], {
    env: {
      PATH: process.env.PATH,
      NODE_ENV: "development",
      PORT: String(port),
      CLIENT_URL: "http://localhost:5173",
      DATABASE_URL: databaseUrl,
      REDIS_URL: TEST_REDIS_URL,
      JWT_ACCESS_SECRET: SECRET,
      JWT_REFRESH_SECRET: "e2e-refresh-secret",
      CAPTCHA_ENABLED: "false",
      SUPERADMIN_LOGIN: "root",
      SUPERADMIN_PASSWORD: "E2e-Password-123!",
    },
    stdio: ["ignore", "pipe", "pipe"],
  });
  child.stdout.on("data", (d) => logs.push(String(d)));
  child.stderr.on("data", (d) => logs.push(String(d)));
  const server = { child, port, logs, exit: new Promise((r) => child.once("exit", (code) => r(code))) };
  servers.push(server);

  for (let i = 0; i < 100; i += 1) {
    try {
      const res = await fetch(`http://127.0.0.1:${port}/ready`);
      if (res.status === 200) return server;
    } catch {
      // ще не слухає
    }
    await sleep(200);
  }
  throw new Error(`Сервер на :${port} не став ready.\n${logs.join("")}`);
}

const token = (userId) => jwt.sign({ sub: userId, type: "access" }, SECRET, { expiresIn: "5m" });

async function connect(server, userId) {
  const client = connectClient(`http://127.0.0.1:${server.port}`, {
    auth: { token: token(userId) },
    transports: ["websocket"],
    reconnection: false,
  });
  clients.push(client);
  await new Promise((resolve, reject) => {
    client.once("connect", resolve);
    client.once("connect_error", (e) => reject(new Error(`connect_error: ${e.message}`)));
  });
  return client;
}

const emitAck = (client, event, payload) =>
  new Promise((resolve) => client.emit(event, payload, resolve));

const waitFor = (client, event, predicate = () => true, timeoutMs = 3000) =>
  new Promise((resolve, reject) => {
    const t = setTimeout(() => reject(new Error(`таймаут ${event}`)), timeoutMs);
    const handler = (payload) => {
      if (!predicate(payload)) return;
      clearTimeout(t);
      client.off(event, handler);
      resolve(payload);
    };
    client.on(event, handler);
  });

before(async () => {
  if (skip) return;
  // Ключі попереднього прогону (heartbeat убитого SIGKILL інстансу живе до
  // 30 с) не повинні впливати на результат.
  const redisMod = await connectTestRedis();
  await redisMod.disconnectRedis();
  db = await createTempDatabase(); // порожня БД: схему створить сам backend
});

after(async () => {
  for (const c of clients) c.close();
  for (const s of servers) {
    if (s.child.exitCode === null) s.child.kill("SIGKILL");
  }
  if (db) await db.drop();
});

test("два інстанси: автоміграція, /ready, спільний presence, повідомлення і шатдаун", { skip, timeout: 60_000 }, async () => {
  const [p1, p2] = [await freePort(), await freePort()];
  const url = db.pool.options.connectionString;

  // Одночасний старт на ПОРОЖНІЙ БД: advisory lock має вберегти від гонки міграцій.
  const [s1, s2] = await Promise.all([startServer(p1, url), startServer(p2, url)]);

  const versions = (await db.pool.query("SELECT version FROM schema_migrations")).rows;
  assert.deepEqual(versions.map((r) => r.version), ["0000_baseline", "0001_message_refs", "0002_user_token_version", "0003_remove_moderation", "0004_room_bans", "0005_toxicity", "0006_message_image_index", "0007_login_key", "0008_image_retention", "0009_gallery_social", "0010_private_chat_state", "0011_dm_sender_index", "0012_dm_recipient_index", "0013_reports_and_deletion"]);

  const ready = await (await fetch(`http://127.0.0.1:${p1}/ready`)).json();
  assert.deepEqual(ready.checks, { postgres: "ok", redis: "ok" });

  const ins = (login) =>
    db.pool.query(
      "INSERT INTO users (login, password_hash, gender) VALUES ($1, 'x', 'male') RETURNING id",
      [login],
    );
  const alice = (await ins("alice")).rows[0].id;
  const bob = (await ins("bob")).rows[0].id;

  // alice -> інстанс 1, bob -> інстанс 2
  const a = await connect(s1, alice);
  const b = await connect(s2, bob);

  const joinA = await emitAck(a, "room:join", ROOM);
  assert.equal(joinA.success, true);
  const joinB = await emitAck(b, "room:join", ROOM);
  assert.equal(joinB.success, true);

  // bob (інстанс 2) бачить alice (інстанс 1) у списку — presence спільний
  assert.deepEqual(joinB.users.map((u) => u.login).sort(), ["alice", "bob"]);
  assert.equal(joinB.count, 2);

  // повідомлення alice (інстанс 1) доходить до bob (інстанс 2)
  const got = waitFor(b, "message:new", (m) => m.text === "привіт з інстансу 1");
  const sent = await emitAck(a, "message:send", { text: "привіт з інстансу 1" });
  assert.equal(sent.success, true);
  assert.equal((await got).author, "alice");

  // витіснення сесії між інстансами
  const closed = waitFor(a, "disconnect");
  const a2 = await connect(s2, alice);
  assert.equal(await closed, "io server disconnect", "стару сесію з інстансу 1 витіснено");
  await emitAck(a2, "room:join", ROOM);

  // graceful shutdown інстансу 2: чистий вихід, а його користувачі зникають зі спільного presence
  const code = s2.exit;
  s2.child.kill("SIGTERM");
  assert.equal(await code, 0, s2.logs.join(""));

  const c = await connect(s1, bob); // bob підключається заново вже до живого інстансу
  const joinC = await emitAck(c, "room:join", ROOM);
  assert.deepEqual(joinC.users.map((u) => u.login), ["bob"], "після зупинки інстансу 2 в кімнаті лишився лише новий bob");
});

test("склад кімнати між інстансами: спершу знімок, далі лише різниця", { skip, timeout: 60_000 }, async () => {
  const [p1, p2] = [await freePort(), await freePort()];
  const url = db.pool.options.connectionString;
  const [s1, s2] = await Promise.all([startServer(p1, url), startServer(p2, url)]);
  const ids = [];
  for (const login of ["delta_a", "delta_b", "delta_c"]) {
    const { rows } = await db.pool.query(
      "INSERT INTO users (login, password_hash, gender) VALUES ($1, 'x', 'male') RETURNING id",
      [login],
    );
    ids.push(rows[0].id);
  }
  const room = "odesa";
  const a = await connect(s1, ids[0]);
  await emitAck(a, "room:join", room);
  await sleep(700);
  const full = [];
  a.on("room:users", (payload) => full.push(payload));

  // входи на обох інстансах: на кожному перша розсилка кімнати — повна, далі різниця
  const b = await connect(s2, ids[1]);
  await emitAck(b, "room:join", room);
  await sleep(700);
  const joined = waitFor(a, "room:users:delta", (d) => d.upsert.some((u) => u.login === "delta_c"));
  const c = await connect(s2, ids[2]);
  await emitAck(c, "room:join", room);
  const delta = await joined;
  assert.deepEqual([delta.upsert.map((u) => u.login), delta.remove, delta.count], [["delta_c"], [], 3]);

  const left = waitFor(a, "room:users:delta", (d) => d.remove.includes(ids[2]));
  c.close();
  assert.equal((await left).count, 2);
  assert.ok(full.length <= 1, `повних знімків: ${full.length}`);
});
