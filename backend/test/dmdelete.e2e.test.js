import test from "node:test";
import assert from "node:assert/strict";
import { TEST_DATABASE_URL, skipPg, createTempDatabase } from "./helpers/infra.js";

test("видалення чату: у себе та в обох із блокуванням", { skip: skipPg }, async () => {
  const db = await createTempDatabase();
  const url = new URL(TEST_DATABASE_URL);
  url.pathname = `/${db.name}`;
  process.env.DATABASE_URL = url.toString();
  const { runMigrations } = await import("../src/db/migrate.js");
  await runMigrations(db.pool);
  const { pool } = await import("../src/config/database.js");
  const { PrivateMessageService: dm } = await import("../src/services/privateMessage.service.js");
  try {
    const user = async (l) => (await pool.query("insert into users(login,login_key,password_hash,email,gender) values($1::varchar,$1::text,'x',$1::text||'@a.b','male') returning id", [l])).rows[0].id;
    const a = await user("ann");
    const b = await user("bob");
    const send = () => dm.sendPrivateMessage({ senderId: a, senderLogin: "ann", recipientLogin: "bob", text: "hi" });
    const history = async (me, other) => (await dm.getConversation({ userId: me, otherLogin: other })).messages.length;
    const list = async (me) => (await dm.listConversations({ userId: me })).length;
    const total = async () => (await pool.query("select count(*)::int n from private_messages")).rows[0].n;

    await send();
    await dm.deleteConversation({ userId: a, userLogin: "ann", otherLogin: "bob", block: false });
    assert.deepEqual([await history(a, "bob"), await list(a), await history(b, "ann")], [0, 0, 1]);
    await send();
    assert.deepEqual([await history(a, "bob"), await history(b, "ann")], [1, 2]);
    await dm.deleteConversation({ userId: b, userLogin: "bob", otherLogin: "ann", block: false });
    assert.equal(await total(), 2); // на сервері зберігається все

    await send(); // bob знову має що бачити
    await dm.deleteConversation({ userId: a, userLogin: "ann", otherLogin: "bob", block: true });
    assert.deepEqual([await total(), await list(a), await list(b)], [3, 0, 1]);
    assert.deepEqual([await history(a, "bob"), await history(b, "ann")], [0, 0]);
    assert.equal((await dm.listConversations({ userId: b }))[0].unreadCount, 0);
    await assert.rejects(send());
    await dm.deleteConversation({ userId: b, userLogin: "bob", otherLogin: "ann", block: false });
    assert.equal(await list(b), 0);
    assert.equal(await total(), 3);
  } finally {
    await pool.end();
    await db.drop();
  }
});
