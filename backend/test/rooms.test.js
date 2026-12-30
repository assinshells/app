import { test } from "node:test";
import assert from "node:assert/strict";
import { createJoinRoom } from "../src/modules/rooms/application/joinRoom.js";
import { createRoomAccess } from "../src/modules/rooms/application/roomAccess.js";
import { toLocks } from "../src/modules/rooms/domain/roomPolicy.js";

const ban = (room) => ({ room, until: new Date(0), permanent: true });

/** Сценарій без Redis, БД і Socket.IO. */
function harness(locksByCall = [[]]) {
  let call = 0;
  const rooms = new Map();
  const log = [];
  const join = createJoinRoom({
    access: { locksOf: async () => toLocks(locksByCall[Math.min(call++, locksByCall.length - 1)]) },
    presence: {
      getSocketRoom: async (id) => rooms.get(id) ?? null,
      join: async (room, id) => rooms.set(id, room),
      leave: async (_room, id) => rooms.delete(id),
      listUsers: async () => [{ login: "a" }],
    },
    history: async (room) => [`history:${room}`],
  });
  const member = {
    socketId: "s1",
    userId: 1,
    profile: { id: 1, login: "a" },
    enter: (room) => log.push(`+${room}`),
    leave: (room) => log.push(`-${room}`),
    roomUsersChanged: async () => {},
    roomsChanged: async () => {},
  };
  return { join: (room) => join(member, room), rooms, log };
}

test("невідома кімната -> за замовчуванням, повторний вхід нічого не змінює", async () => {
  const h = harness();
  const first = await h.join("nope");
  assert.equal(first.snapshot.room, "general");
  assert.deepEqual(first.systemEvents.map((e) => e.payload.event), ["join"]);
  assert.deepEqual((await h.join("general")).systemEvents, []);
  assert.deepEqual(h.log, ["+general"]);
});

test("закрита кімната веде в «Бєспрєдєл»", async () => {
  const h = harness([[ban("kyiv")]]);
  const { snapshot } = await h.join("kyiv");
  assert.equal(snapshot.room, "bespredel");
  assert.equal(snapshot.blocked.room, "kyiv");
  assert.deepEqual(h.log, ["+bespredel"]);
});

test("бан, виданий під час входу, виводить із кімнати", async () => {
  const h = harness([[], [ban("kyiv")]]);
  const { snapshot, systemEvents } = await h.join("kyiv");
  assert.equal(snapshot.room, "bespredel");
  assert.deepEqual(snapshot.messages, ["history:bespredel"]);
  assert.deepEqual(h.log, ["+kyiv", "-kyiv", "+bespredel"]);
  assert.deepEqual(systemEvents.map((e) => `${e.payload.event}@${e.scopeRoom}`),
    ["join@kyiv", "switch@kyiv", "join@bespredel"]);
});

test("читання: перевіряється та сама кімната, яку повертають", async () => {
  const access = createRoomAccess({ bans: { listByUser: async () => [ban("general")] } });
  for (const requested of [undefined, "nope", "general", ["a"]]) {
    await assert.rejects(access.assertCanRead(1, requested), { code: "ROOM_LOCKED" });
  }
  assert.equal(await access.assertCanRead(1, "kyiv"), "kyiv");
});
