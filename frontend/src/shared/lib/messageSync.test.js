import test from "node:test";
import assert from "node:assert/strict";
import { mergeHistory, createOutbox, applyUserDelta, trimFeed } from "./messageSync.js";

const msg = (id, extra = {}) => ({ id: String(id), timestamp: id, ...extra });
const ids = (list) => list.map((m) => m.id);

test("живе повідомлення, що прийшло до відповіді з історією, не губиться", () => {
  assert.deepEqual(ids(mergeHistory([msg(3)], [msg(1), msg(2)])), ["1", "2", "3"]);
});

test("з перетином зберігаються довантажені старі сторінки", () => {
  assert.deepEqual(ids(mergeHistory([msg(1), msg(2)], [msg(2), msg(3)])), ["1", "2", "3"]);
});

test("без перетину старе відкидається, щоб не лишити діру", () => {
  assert.deepEqual(ids(mergeHistory([msg(1), msg(2)], [msg(60), msg(61)])), ["60", "61"]);
});

test("чужа кімната відсіюється; системні лишаються лише в тій самій", () => {
  const current = [msg(5, { room: "a" }), msg(6, { type: "system" })];
  assert.deepEqual(ids(mergeHistory(current, [msg(4, { room: "b" })], { room: "b" })), ["4"]);
  assert.deepEqual(ids(mergeHistory(current, [], { room: "a", keepSystem: true })), ["5", "6"]);
});

test("повтор без відповіді сервера має той самий id, після відповіді — новий", () => {
  const outbox = createOutbox();
  const first = outbox.idFor("hello");
  assert.equal(outbox.idFor("hello"), first);
  outbox.settle("hello");
  assert.notEqual(outbox.idFor("hello"), first);
});

test("різниця складу: оновлення на місці, нові в кінець, повтор нічого не псує", () => {
  const users = [{ id: 1, status: "a" }, { id: 2 }];
  const delta = { upsert: [{ id: 1, status: "b" }, { id: 3 }], remove: [2] };
  const once = applyUserDelta(users, delta);
  assert.deepEqual(once, [{ id: 1, status: "b" }, { id: 3 }]);
  assert.deepEqual(applyUserDelta(once, delta), once);
});

test("стрічка обрізається лише після межі", () => {
  const list = (n) => Array.from({ length: n }, (_, i) => i);
  assert.equal(trimFeed(list(1000)).length, 1000);
  assert.deepEqual([trimFeed(list(1001)).length, trimFeed(list(1001))[0]], [800, 201]);
});
