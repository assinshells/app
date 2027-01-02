import sharp from "sharp";
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { io as connectClient } from "socket.io-client";
import { createTempDatabase, connectTestRedis, skipPg, skipRedis, TEST_REDIS_URL, sleep } from "./helpers/infra.js";

/** Регресії аудиту: обхід бану, гонки входу й refresh, зміна email, SQL. */
const SERVER = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../src/server.js");
const PORT = 3917;
const BASE = `http://127.0.0.1:${PORT}`;
const skip = skipPg || skipRedis;
let db, redisMod, child;
let logs = "";
const sockets = [];

const call = (url, body, headers = {}, method) =>
  fetch(BASE + url, {
    method: method ?? (body ? "POST" : "GET"),
    headers: { "content-type": "application/json", ...headers },
    body: body && JSON.stringify(body),
  });
const cookies = (res) => res.headers.getSetCookie().map((c) => c.split(";")[0]).join("; ");
const register = async (login) => {
  const start = await call("/api/auth/login", { login, password: "secret-pass-1" });
  const res = await call("/api/auth/register", { noEmail: true }, { cookie: cookies(start) });
  const json = await res.json();
  return { token: json.accessToken, csrf: json.csrfToken, cookie: cookies(res) };
};
const auth = (u) => ({ authorization: `Bearer ${u.token}` });
const open = (u) =>
  new Promise((resolve, reject) => {
    const sock = connectClient(BASE, { auth: { token: u.token }, transports: ["websocket"], reconnection: false });
    sockets.push(sock);
    sock.once("connect", () => resolve(sock));
    sock.once("connect_error", reject);
  });
const ask = (sock, event, data) => sock.timeout(5000).emitWithAck(event, data);
const userId = async (login) => (await db.pool.query("SELECT id FROM users WHERE login = $1", [login])).rows[0].id;
const roomsOf = async (login) => {
  const found = [];
  for await (const keys of redisMod.redisClient.scanIterator({ MATCH: "presence:room:*" })) {
    for (const key of [keys].flat()) {
      const entries = Object.values(await redisMod.redisClient.hGetAll(key));
      if (entries.some((e) => JSON.parse(e).login === login)) found.push(key.split(":").at(-1));
    }
  }
  return found;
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
      RATE_LIMIT_LOGIN_MAX: "1000", RATE_LIMIT_REGISTER_MAX: "1000", REGISTRATION_START_MAX_PER_IP: "1000",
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

const picture = () =>
  sharp({ create: { width: 8, height: 8, channels: 3, background: "#369" } }).jpeg().toBuffer();

test("забанений не отримує історію без room чи з невідомою кімнатою", { skip }, async () => {
  const user = await register("banned1");
  await db.pool.query(
    "INSERT INTO room_bans (user_id, room, until, permanent) VALUES ($1, 'general', NOW(), TRUE)",
    [await userId("banned1")],
  );
  for (const query of ["", "?room=nope", "?room=general", "?room=a&room=b"]) {
    const res = await call(`/api/messages${query}`, null, auth(user));
    assert.equal(res.status, 403, query);
  }
});

test("паралельні room:join лишають сокет в одній кімнаті", { skip }, async () => {
  const sock = await open(await register("racer"));
  const rooms = ["dating", "sex", "lgbt", "bespredel", "general"];
  const results = await Promise.all(rooms.map((room) => ask(sock, "room:join", { room })));
  assert.ok(results.every((r) => r.success));
  assert.equal((await roomsOf("racer")).length, 1);
  sock.disconnect();
  await sleep(300);
  assert.deepEqual(await roomsOf("racer"), []);
});

test("відключення під час входу не лишає запису presence", { skip }, async () => {
  const sock = await open(await register("leaver"));
  sock.emit("room:join", { room: "general" });
  sock.emit("room:join", { room: "dating" });
  await sleep(5);
  sock.disconnect();
  await sleep(500);
  assert.deepEqual(await roomsOf("leaver"), []);
});

test("один refresh-токен спрацьовує лише один раз", { skip }, async () => {
  // Рівень сервісу: через HTTP запити рідко перетинаються настільки щільно.
  await register("refresher");
  const url = new URL(process.env.TEST_DATABASE_URL);
  url.pathname = `/${db.name}`;
  Object.assign(process.env, {
    DATABASE_URL: url.toString(), JWT_ACCESS_SECRET: "s-access", JWT_REFRESH_SECRET: "s-refresh",
  });
  const { TokenService } = await import("../src/services/token.service.js");
  const { pool } = await import("../src/config/database.js");
  const { refreshToken } = await TokenService.issueTokenPair(await userId("refresher"), 0);
  const results = await Promise.allSettled(
    Array.from({ length: 10 }, () => TokenService.rotateRefreshToken(refreshToken)),
  );
  await pool.end();
  assert.equal(results.filter((r) => r.status === "fulfilled").length, 1);
});

test("паралельний підбір пароля не обходить ліміт", { skip }, async () => {
  await register("guessed");
  const statuses = await Promise.all(
    Array.from({ length: 50 }, (_, i) =>
      call("/api/auth/login", { login: "guessed", password: `wrong-${i}` }).then((r) => r.status)),
  );
  assert.equal(statuses.filter((s) => s === 401).length, 10);
  assert.equal(statuses.filter((s) => s === 429).length, 40);
  // З тієї самої адреси навіть вірний пароль чекає кінця вікна.
  assert.equal((await call("/api/auth/login", { login: "guessed", password: "secret-pass-1" })).status, 429);
});

test("email змінюється лише з поточним паролем", { skip }, async () => {
  const user = await register("mailer");
  const patch = (body) => call("/api/auth/email", body, auth(user), "PATCH");
  assert.equal((await patch({ email: "a@b.co" })).status, 400);
  assert.equal((await patch({ email: "a@b.co", password: "nope-nope" })).status, 400);
  const requested = await patch({ email: "a@b.co", password: "secret-pass-1" });
  assert.equal(requested.status, 200);
  assert.equal((await requested.json()).pending, true);
  const stored = async () =>
    (await db.pool.query("SELECT email FROM users WHERE login = 'mailer'")).rows[0].email;
  assert.equal(await stored(), null, "без коду адреса не змінюється");

  await sleep(200);
  const code = [...logs.matchAll(/a@b\.co: (\d{6})/g)].at(-1)[1];
  const confirm = (value) => call("/api/auth/email/confirm", { code: value }, auth(user));
  assert.equal((await confirm(code === "000000" ? "111111" : "000000")).status >= 400, true);
  assert.equal(await stored(), null);
  assert.equal((await confirm("abc")).status, 400, "невірний формат — не 500");
  const both = await Promise.all([confirm(code), confirm(code)]);
  assert.equal(both.filter((r) => r.status === 200).length, 1, "код одноразовий");
  assert.equal(await stored(), "a@b.co");
});

test("особисті повідомлення: історія і найновіші діалоги", { skip }, async () => {
  const me = await register("inbox");
  const myId = await userId("inbox");
  for (let i = 0; i < 60; i += 1) {
    const { rows } = await db.pool.query(
      "INSERT INTO users (login, password_hash, gender) VALUES ($1, 'x', 'male') RETURNING id", [`peer${i}`]);
    await db.pool.query(
      "INSERT INTO private_messages (sender_id, recipient_id, text, created_at) VALUES ($1, $2, 'hi', NOW() + make_interval(secs => $3))",
      [rows[0].id, myId, i]);
  }
  const sock = await open(me);
  const { conversations } = await ask(sock, "dm:list", {});
  assert.equal(conversations.length, 50);
  assert.equal(conversations[0].login, "peer59");
  const history = await ask(sock, "dm:open", { login: "peer59" });
  assert.equal(history.messages.length, 1);
});

test("флуд командами обрізається лімітом, інші події працюють", { skip }, async () => {
  const sock = await open(await register("flooder"));
  const results = await Promise.all(
    Array.from({ length: 200 }, (_, i) => ask(sock, "status:update", { status: i % 2 ? "busy" : "away" })),
  );
  const accepted = results.filter((r) => r.success).length;
  assert.ok(accepted >= 10 && accepted <= 12, `прийнято ${accepted}`);
  assert.ok(results.some((r) => r.code === "RATE_LIMITED"));
  assert.equal((await ask(sock, "friend:list", {})).success, true);
});

test("картинка кімнати недоступна тому, кому кімнату закрито", { skip }, async () => {
  const author = await register("painter");
  const viewer = await register("viewer");
  const sock = await open(author);
  await ask(sock, "room:join", { room: "kyiv" });
  const image = await picture();
  assert.equal((await ask(sock, "message:send", { image })).success, true);
  const { rows } = await db.pool.query("SELECT image_id FROM messages WHERE image_id IS NOT NULL");
  const get = () => call(`/api/images/${rows[0].image_id}`, null, auth(viewer)).then((r) => r.status);

  assert.equal(await get(), 200);
  await db.pool.query(
    "INSERT INTO room_bans (user_id, room, until, permanent) VALUES ($1, 'kyiv', NOW(), TRUE)",
    [await userId("viewer")],
  );
  assert.equal(await get(), 403);
});

test("двійник наявного ніка не реєструється", { skip }, async () => {
  await register("kateryna");
  for (const login of ["Kateryna", "KATERYNA"]) {
    const res = await call("/api/auth/login", { login, password: "secret-pass-1" });
    assert.equal(res.status, 409, login);
  }
});

test("з одночасних підключень живим лишається одне", { skip }, async () => {
  const user = await register("twins");
  for (let round = 0; round < 5; round += 1) {
    const all = await Promise.all([open(user), open(user), open(user)]);
    await sleep(500);
    assert.equal(all.filter((s) => s.connected).length, 1, `раунд ${round}`);
    all.forEach((s) => s.disconnect());
    await sleep(100);
  }
});

test("старі картинки стираються, повідомлення лишаються; стороннім — не 410", { skip }, async () => {
  const author = await register("archivist");
  const stranger = await register("outsider");
  const sock = await open(author);
  await ask(sock, "room:join", { room: "lviv" });
  const image = await picture();
  assert.equal((await ask(sock, "message:send", { image })).success, true);
  const { rows } = await db.pool.query(
    "SELECT image_id AS id FROM messages WHERE room = 'lviv' AND image_id IS NOT NULL",
  );
  const { id } = rows[0];
  const get = (user) => call(`/api/images/${id}`, null, auth(user)).then((r) => r.status);
  const { purgeExpiredImages } = await import("../src/services/imageRetention.service.js");

  await purgeExpiredImages(30, db.pool);
  assert.equal(await get(author), 200, "свіжу картинку не чіпаємо");

  await db.pool.query("UPDATE chat_images SET created_at = NOW() - INTERVAL '31 days' WHERE id = $1", [id]);
  assert.equal(await purgeExpiredImages(30, db.pool), 1);
  assert.equal(await purgeExpiredImages(30, db.pool), 0, "повторно не обробляється");
  assert.equal(await get(author), 410);

  const after = await db.pool.query(
    "SELECT octet_length(i.data) AS bytes, i.size, m.id FROM chat_images i JOIN messages m ON m.image_id = i.id WHERE i.id = $1",
    [id],
  );
  assert.equal(after.rows[0].bytes, 0);
  assert.ok(after.rows[0].size > 0);

  await db.pool.query(
    "INSERT INTO room_bans (user_id, room, until, permanent) VALUES ($1, 'lviv', NOW(), TRUE)",
    [await userId("outsider")],
  );
  assert.equal(await get(stranger), 403);
});

test("догрузка історії: без пропусків і дублів, чужий курсор нічого не дає", { skip }, async () => {
  const me = await register("reader");
  await register("writer");
  const [myId, otherId] = [await userId("reader"), await userId("writer")];
  // Трійки з однаковим часом перевіряють, що курсор враховує й id.
  await db.pool.query(
    `INSERT INTO messages (author_id, room, text, created_at)
     SELECT $1, 'sumy', 'm' || g, NOW() - INTERVAL '1 day' + make_interval(secs => g / 3) FROM generate_series(1, 130) g`,
    [myId],
  );
  await db.pool.query(
    `INSERT INTO private_messages (sender_id, recipient_id, text, created_at)
     SELECT $1, $2, 'd' || g, NOW() - INTERVAL '1 day' + make_interval(secs => g / 3) FROM generate_series(1, 120) g`,
    [otherId, myId],
  );
  const sock = await open(me);

  const walk = async (first, next) => {
    let all = first;
    let hasMore = true;
    while (hasMore) {
      const page = await next(all[0].id);
      assert.equal(page.success, true);
      all = [...page.messages, ...all];
      hasMore = page.hasMore;
    }
    return all.map((m) => m.text);
  };
  const expected = (prefix, n) => Array.from({ length: n }, (_, i) => `${prefix}${i + 1}`);

  const joined = await ask(sock, "room:join", { room: "sumy" });
  assert.deepEqual(await walk(joined.messages, (before) => ask(sock, "room:history", { before })), expected("m", 130));

  const dm = await ask(sock, "dm:open", { login: "writer" });
  assert.deepEqual(
    await walk(dm.messages, (before) => ask(sock, "dm:history", { login: "writer", before })),
    expected("d", 120),
  );

  // id з іншої кімнати чи чужого діалогу як курсор не працює
  const foreign = (await db.pool.query("SELECT id::text FROM messages WHERE room = 'general' LIMIT 1")).rows[0]?.id ?? "1";
  assert.deepEqual((await ask(sock, "room:history", { before: foreign })).messages, []);
  assert.deepEqual((await ask(sock, "dm:history", { login: "nobody", before: "1" })).messages, []);
  assert.equal((await ask(sock, "room:history", { before: "1; drop" })).success, false);
});
