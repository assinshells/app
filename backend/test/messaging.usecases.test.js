import { test } from "node:test";
import assert from "node:assert/strict";
import { createSendRoomMessage } from "../src/modules/messaging/application/sendRoomMessage.js";
import { createSendDirectMessage } from "../src/modules/messaging/application/sendDirectMessage.js";
import { MessageService } from "../src/services/message.service.js";
import { PrivateMessageService } from "../src/services/privateMessage.service.js";
import { CHAT_LIMITS } from "../src/constants/chat.constants.js";

function world({ command = false, toxic = false, spam = false } = {}) {
  const log = [];
  const step = (name, fail) => async () => {
    log.push(name);
    if (fail) throw new Error(name);
  };
  const messages = {
    validate: MessageService.validate,
    sendMessage: async (m) => (log.push("save"), { ...m, id: "1" }),
  };
  const send = createSendRoomMessage({ messages, antiSpam: { assertAllowed: step("antispam", spam) } });
  const ports = {
    handleCommand: async () => (log.push("command"), command),
    moderate: step("filter", toxic),
    publish: () => log.push("publish"),
  };
  const input = { author: { id: 1, login: "a" }, room: "general", text: "привіт" };
  return { log, run: (patch) => send({ ...input, ...patch }, ports) };
}

test("порядок кроків відправки", async () => {
  const w = world();
  await w.run();
  assert.deepEqual(w.log, ["command", "filter", "antispam", "save", "publish"]);
});

test("без кімнати і команда фільтра нічого не публікують", async () => {
  const none = world();
  assert.equal((await none.run({ room: null })).rejected.code, "ROOM_REQUIRED");
  assert.deepEqual(none.log, []);
  const command = world({ command: true });
  await command.run();
  assert.deepEqual(command.log, ["command"]);
});

test("невалідне повідомлення не доходить до фільтра й антиспаму", async () => {
  for (const text of ["   ", "x".repeat(CHAT_LIMITS.MAX_MESSAGE_LENGTH + 1)]) {
    const w = world();
    await assert.rejects(w.run({ text }), { code: "MESSAGE_VALIDATION_FAILED" });
    assert.deepEqual(w.log, ["command"]);
  }
});

test("відмова фільтра чи антиспаму зупиняє збереження", async () => {
  for (const setup of [{ toxic: true }, { spam: true }]) {
    const w = world(setup);
    await assert.rejects(w.run());
    assert.ok(!w.log.includes("save") && !w.log.includes("publish"));
  }
});

test("особисте: собі чи порожнє не рахується антиспамом", async () => {
  let counted = 0;
  const send = createSendDirectMessage({
    messages: {
      validate: PrivateMessageService.validate,
      sendPrivateMessage: async () => ({ message: {}, recipientId: 2 }),
    },
    antiSpam: { assertAllowed: async () => (counted += 1) },
  });
  const sender = { id: 1, login: "a" };
  const published = [];
  const ports = { publish: (id) => published.push(id) };
  await assert.rejects(send({ sender, recipientLogin: "a", text: "hi" }, ports));
  await assert.rejects(send({ sender, recipientLogin: "b", text: "" }, ports));
  assert.equal(counted, 0);
  await send({ sender, recipientLogin: "b", text: "hi" }, ports);
  assert.deepEqual(published, [2]);
});
