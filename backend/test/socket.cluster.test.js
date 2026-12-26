import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import http from "node:http";
import { Server } from "socket.io";
import { io as connectClient } from "socket.io-client";
import { createAdapter } from "@socket.io/redis-adapter";
import { connectTestRedis, skipRedis, sleep } from "./helpers/infra.js";

/**
 * Кластерний тест: ДВА Socket.IO-сервери (два "інстанси" backend) на різних
 * портах діляться одним Redis через @socket.io/redis-adapter. Перевіряємо
 * саме те, що ламалося при горизонтальному масштабуванні: розсилку по
 * кімнатах, витіснення сесії й модерацію сокетів сусіднього інстансу.
 */

let redisMod;
let instances = [];
const clients = [];
let RoomPresenceFactory;
let singleSessionGuard;
let wasReplaced;
let forceLeaveRoom;
let forceDisconnectUser;
let dmChannel;

async function startInstance(name) {
  const httpServer = http.createServer();
  const io = new Server(httpServer);
  const sub = redisMod.redisClient.duplicate();
  await sub.connect();
  io.adapter(createAdapter(redisMod.redisClient, sub));

  // мінімальна авторизація: userId береться з handshake.auth (у проєкті — JWT)
  io.use((socket, next) => {
    socket.data.userId = Number(socket.handshake.auth.userId);
    socket.data.login = `u${socket.data.userId}`;
    next();
  });
  io.use(singleSessionGuard(io));
  io.on("connection", (socket) => {
    socket.join(dmChannel(socket.data.userId));
    socket.on("room:join", async (room, ack) => {
      socket.join(room);
      await presence.join(room, socket.id, { id: socket.data.userId, login: socket.data.login });
      ack?.();
    });
    socket.on("disconnect", async () => {
      const room = await presence.getSocketRoom(socket.id);
      if (room) await presence.leave(room, socket.id);
    });
  });

  const presence = RoomPresenceFactory({ redis: redisMod.redisClient, instanceId: name, rooms: ["lobby"] });
  await presence.start();
  await new Promise((resolve) => httpServer.listen(0, resolve));
  const inst = { name, io, httpServer, sub, presence, port: httpServer.address().port };
  instances.push(inst);
  return inst;
}

async function connect(inst, userId) {
  const client = connectClient(`http://127.0.0.1:${inst.port}`, {
    auth: { userId },
    transports: ["websocket"],
    reconnection: false,
  });
  clients.push(client);
  await new Promise((resolve, reject) => {
    client.once("connect", resolve);
    client.once("connect_error", reject);
  });
  return client;
}

const nextEvent = (client, event, timeoutMs = 2000) =>
  new Promise((resolve, reject) => {
    const t = setTimeout(() => reject(new Error(`таймаут події ${event}`)), timeoutMs);
    client.once(event, (payload) => {
      clearTimeout(t);
      resolve(payload);
    });
  });

before(async () => {
  if (skipRedis) return;
  redisMod = await connectTestRedis();
  ({ createRoomPresence: RoomPresenceFactory } = await import("../src/sockets/presence.js"));
  ({ singleSessionGuard, wasReplaced } = await import("../src/sockets/singleSession.js"));
  ({ forceLeaveRoom, forceDisconnectUser } = await import("../src/sockets/moderationEnforcement.js"));
  ({ dmChannel } = await import("../src/constants/chat.constants.js"));
});

after(async () => {
  for (const c of clients) c.close();
  for (const inst of instances) {
    await inst.presence.stop();
    await new Promise((r) => inst.io.close(r));
    if (inst.sub.isOpen) await inst.sub.quit();
  }
  if (redisMod) await redisMod.disconnectRedis();
});

test("io.to(room).emit на одному інстансі долітає до клієнта на іншому", { skip: skipRedis }, async () => {
  const a = await startInstance("A");
  const b = await startInstance("B");
  const clientOnB = await connect(b, 101);
  await new Promise((r) => clientOnB.emit("room:join", "lobby", r));

  const received = nextEvent(clientOnB, "message:new");
  a.io.to("lobby").emit("message:new", { text: "hello from A" });
  assert.deepEqual(await received, { text: "hello from A" });
});

test("витіснення сесії працює крізь інстанси, disconnect-обробник бачить позначку", { skip: skipRedis }, async () => {
  const [a, b] = instances;
  const first = await connect(a, 202);
  const firstId = first.id;
  const closed = nextEvent(first, "disconnect");

  await connect(b, 202); // той самий акаунт на іншому інстансі

  assert.equal(await closed, "io server disconnect");
  await sleep(50);
  assert.equal(await wasReplaced(firstId), true);
});

test("модерація з інстансу B виштовхує сокет, що живе на інстансі A", { skip: skipRedis }, async () => {
  const [a, b] = instances;
  const victim = await connect(a, 303);
  await new Promise((r) => victim.emit("room:join", "lobby", r));
  assert.equal(await b.presence.countUsers("lobby") >= 1, true);

  const notified = nextEvent(victim, "moderation:kicked");
  await forceLeaveRoom(b.io, 303, "lobby", { event: "moderation:kicked", reason: "test" });

  assert.deepEqual(await notified, { room: "lobby", reason: "test" });
  // presence очищено, "поточна кімната" сокета в Redis обнулена
  const users = await a.presence.listUsers("lobby");
  assert.equal(users.some((u) => u.id === 303), false);
  assert.equal(await a.presence.getSocketRoom(victim.id), null);

  // сокет реально покинув кімнату: розсилка в lobby його вже не торкається
  let got = false;
  victim.once("probe", () => { got = true; });
  a.io.to("lobby").emit("probe");
  await sleep(150);
  assert.equal(got, false);
});

test("глобальний бан з інстансу B розриває з'єднання на інстансі A", { skip: skipRedis }, async () => {
  const [a, b] = instances;
  const victim = await connect(a, 404);
  await new Promise((r) => victim.emit("room:join", "lobby", r));

  const closed = nextEvent(victim, "disconnect", 3000);
  await forceDisconnectUser(b.io, 404, { event: "moderation:banned", reason: "x" });
  assert.equal(await closed, "io server disconnect");
  await sleep(100);
  assert.equal((await a.presence.listUsers("lobby")).some((u) => u.id === 404), false);
});
