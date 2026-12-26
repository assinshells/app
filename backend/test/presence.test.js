import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { connectTestRedis, skipRedis } from "./helpers/infra.js";

let redisMod;
let createRoomPresence;
const ROOMS = ["r1", "r2", "r3"];
const user = (id, extra = {}) => ({ id, login: `u${id}`, gender: "male", color: "black", status: "online", ...extra });

before(async () => {
  if (skipRedis) return;
  redisMod = await connectTestRedis();
  ({ createRoomPresence } = await import("../src/sockets/presence.js"));
});
after(async () => {
  if (redisMod) await redisMod.disconnectRedis();
});

const make = (instanceId) =>
  createRoomPresence({ redis: redisMod.redisClient, instanceId, rooms: ROOMS });

test("два інстанси бачать спільний склад кімнати і лічильники", { skip: skipRedis }, async () => {
  const a = make("inst-a");
  const b = make("inst-b");
  await a.start();
  await b.start();

  await a.join("r1", "sock-1", user(1));
  await b.join("r1", "sock-2", user(2));
  await b.join("r2", "sock-3", user(3));

  assert.deepEqual((await a.listUsers("r1")).map((u) => u.id).sort(), [1, 2]);
  assert.deepEqual(await b.countsByRoom(), { r1: 2, r2: 1, r3: 0 });
  assert.equal(await a.getSocketRoom("sock-2"), "r1");

  // службове поле instanceId не витікає клієнту
  assert.ok((await a.listUsers("r1")).every((u) => !("instanceId" in u)));

  await a.stop();
  await b.stop();
});

test("один userId у двох сокетах рахується один раз", { skip: skipRedis }, async () => {
  const a = make("inst-dup");
  await a.start();
  await a.join("r1", "sock-x", user(7));
  await a.join("r1", "sock-y", user(7));
  assert.equal(await a.countUsers("r1"), 1);
  await a.leave("r1", "sock-x");
  assert.equal(await a.countUsers("r1"), 1);
  await a.leave("r1", "sock-y");
  assert.equal(await a.countUsers("r1"), 0);
  assert.equal(await a.getSocketRoom("sock-x"), null);
  await a.stop();
});

test("записи мертвого інстансу ігноруються і прибираються", { skip: skipRedis }, async () => {
  const live = make("inst-live");
  const dead = make("inst-dead");
  await live.start();
  await dead.start();

  await live.join("r3", "s-live", user(10));
  await dead.join("r3", "s-dead", user(11));
  assert.equal(await live.countUsers("r3"), 2);

  await dead.stop(); // імітація падіння: heartbeat зникає
  assert.deepEqual((await live.listUsers("r3")).map((u) => u.id), [10]);

  await new Promise((r) => setTimeout(r, 100)); // лінивий hDel
  const raw = await redisMod.redisClient.hGetAll("presence:room:r3");
  assert.deepEqual(Object.keys(raw), ["s-live"]);
  await live.stop();
});

test("updateStatus міняє лише status; для відсутнього сокета повертає false", { skip: skipRedis }, async () => {
  const a = make("inst-st");
  await a.start();
  await a.join("r2", "s1", user(20));
  assert.equal(await a.updateStatus("r2", "s1", "busy"), true);
  const [u] = await a.listUsers("r2");
  assert.equal(u.status, "busy");
  assert.equal(u.login, "u20");
  assert.equal(await a.updateStatus("r2", "nope", "away"), false);
  await a.leave("r2", "s1");
  await a.stop();
});

test("join з явним власником зберігає запис живим, поки живий власник", { skip: skipRedis }, async () => {
  const owner = make("inst-owner");
  const caller = make("inst-caller");
  await owner.start();
  await caller.start();

  // caller переносить сокет, що належить owner (сценарій модерації)
  await caller.join("r1", "s-owned", user(30), "inst-owner");
  assert.equal(await caller.getOwnerInstance("r1", "s-owned"), "inst-owner");

  await caller.stop(); // впав інстанс-викликач
  assert.equal(await owner.countUsers("r1"), 1);
  await owner.leave("r1", "s-owned");
  await owner.stop();
});
