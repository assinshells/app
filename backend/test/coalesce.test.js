import { test } from "node:test";
import assert from "node:assert/strict";
import { coalesce } from "../src/sockets/coalesce.js";
import { sleep } from "./helpers/infra.js";

test("сплеск змін — дві розсилки, остання з актуальним станом", async () => {
  let state = 0;
  const sent = [];
  const trigger = coalesce(async () => sent.push(state), 30);
  for (let i = 0; i < 100; i++) {
    state = i + 1;
    trigger();
  }
  await sleep(100);
  assert.deepEqual(sent, [1, 100]);
});

test("зміна під час відправки не губиться", async () => {
  let state = "old";
  const sent = [];
  const trigger = coalesce(async () => {
    const snapshot = state; // прочитано до зміни
    await sleep(20);
    sent.push(snapshot);
  }, 10);
  const first = trigger();
  state = "new";
  trigger();
  await first;
  await sleep(80);
  assert.deepEqual(sent, ["old", "new"]);
});
