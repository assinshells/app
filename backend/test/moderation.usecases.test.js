import { test } from "node:test";
import assert from "node:assert/strict";
import { createModeration } from "../src/modules/moderation/application/moderation.js";
import { createEnforceFilter } from "../src/modules/moderation/application/enforceFilter.js";
import { toLocks } from "../src/modules/rooms/domain/roomPolicy.js";

const people = {
  1: { id: 1, login: "mod", role: "moderator" },
  2: { id: 2, login: "vasya", role: "user" },
  3: { id: 3, login: "boss", role: "admin" },
};

function world({ room = "kyiv", category = "insult", strikes = 0 } = {}) {
  const log = [];
  const rec = (name) => async (...args) => { log.push([name, ...args]); };
  let count = strikes;
  const deps = {
    users: {
      findById: async (id) => people[id],
      findByLogin: async (login) => Object.values(people).find((u) => u.login === login) ?? null,
      updateRole: rec("updateRole"),
    },
    bans: { add: rec("ban"), lift: rec("lift") },
    presence: { getSocketRoom: async () => room, listUsers: async () => Object.values(people) },
    access: { locksOf: async () => toLocks([]) },
    strikes: { resetStrikes: rec("reset") },
    filter: { inspect: async () => category, addStrike: async () => (count += 1), resetStrikes: rec("reset") },
    refs: { authorsOf: async () => [] },
    bot: { get: async () => ({ id: 9, login: "bot" }), say: rec("say") },
  };
  const notifier = {
    evict: rec("evict"),
    locksChanged: (...a) => log.push(["locks", ...a]),
    roleChanged: (...a) => log.push(["role", ...a]),
    movedToPrison: (...a) => log.push(["moved", ...a]),
  };
  return { deps, notifier, log, names: () => log.map((e) => e[0]) };
}

test("відмови модерації нічого не змінюють", async () => {
  const cases = [
    ["ban", { actorId: 2, login: "mod" }, {}, /прав/],
    ["ban", { actorId: 1, login: "mod" }, {}, /себе/],
    ["ban", { actorId: 1, login: "nobody" }, {}, /не знайдено/],
    ["ban", { actorId: 1, login: "vasya", permanent: true }, {}, /прав/],
    ["ban", { actorId: 3, login: "vasya", permanent: true }, { room: "bespredel" }, /не можна закрити/],
    ["ban", { actorId: 1, login: "vasya" }, { room: null }, /зайдіть/],
    ["unban", { actorId: 1, login: "boss" }, {}, /прав/],
    ["setRole", { actorId: 1, login: "vasya", role: "admin" }, {}, /прав/],
    ["setRole", { actorId: 3, login: "vasya", role: "superadmin" }, {}, /прав/],
  ];
  for (const [action, input, setup, expected] of cases) {
    const w = world(setup);
    const result = await createModeration(w.deps)[action](input, w.notifier);
    assert.equal(result.success, false);
    assert.match(result.message, expected);
    assert.deepEqual(w.log, []);
  }
});

test("бан: запис, скидання попереджень, виселення, сповіщення", async () => {
  const w = world();
  const result = await createModeration(w.deps).ban({ actorId: 1, login: "vasya", socketId: "s" }, w.notifier);
  assert.equal(result.success, true);
  assert.deepEqual(w.names(), ["ban", "reset", "evict", "locks"]);
});

const message = { userId: 2, login: "vasya", room: "kyiv", text: "щось образливе" };

test("фільтр: перше порушення — лише попередження", async () => {
  const w = world();
  await assert.rejects(createEnforceFilter(w.deps)(message, w.notifier), { code: "TOXIC_MESSAGE" });
  assert.deepEqual(w.names(), ["say"]);
});

test("фільтр: третє порушення переводить користувача, але не модератора", async () => {
  const user = world({ strikes: 2 });
  await assert.rejects(createEnforceFilter(user.deps)(message, user.notifier), /Бєспрєдєл/);
  assert.deepEqual(user.names(), ["reset", "ban", "evict", "moved", "say", "say", "locks"]);

  const staff = world({ strikes: 5 });
  await assert.rejects(createEnforceFilter(staff.deps)({ ...message, userId: 1 }, staff.notifier), /Попередження/);
  assert.deepEqual(staff.names(), ["say"]);
});

test("фільтр: чисте повідомлення проходить", async () => {
  const w = world({ category: null });
  await createEnforceFilter(w.deps)(message, w.notifier);
  assert.deepEqual(w.log, []);
});
