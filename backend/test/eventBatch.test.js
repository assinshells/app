import { describe, test, before, after } from "node:test";
import assert from "node:assert/strict";
import { createClient } from "redis";
import { TEST_REDIS_URL, skipRedis } from "./helpers/infra.js";
import { createEventBatch } from "../src/sockets/eventBatch.js";
import { groupByGender, getSystemVerb } from "../../frontend/src/shared/lib/systemMessage.js";

const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const G = { m: "male", f: "female", u: "unknown" };
const line = ({ event, room, users }) =>
  `${event}:${room} ` +
  groupByGender(users)
    .map((g) => `${getSystemVerb(event, g.gender)} ${g.users.map((u) => u.login).join(", ")}`)
    .join(", ");

describe("eventBatch", { skip: skipRedis }, () => {
  let redis;
  before(async () => {
    redis = createClient({ url: TEST_REDIS_URL });
    await redis.connect();
  });
  after(() => redis.quit());

  function setup() {
    const out = [];
    const batch = createEventBatch({
      redis, windowMs: 150, rooms: ["a", "b"], emit: (_s, data) => out.push(line(data)),
    });
    const scope = `t-${Math.random()}`;
    const send = async (event, room, ...logins) => {
      for (const login of logins) {
        await batch.add(scope, { event, room: room ?? scope, user: { login, gender: G[login[0]] } });
      }
    };
    return { out, scope, send };
  }

  test("виходи групуються за статтю", async () => {
    const h = setup();
    await h.send("leave", null, "u1", "f1", "m1", "m2");
    await wait(300);
    assert.deepEqual(h.out, [`leave:${h.scope} вийшов m1, m2, вийшла f1, виповзло u1`]);
  });

  test("переходи в різні кімнати не змішуються", async () => {
    const h = setup();
    await h.send("switch", "a", "u1", "m1");
    await h.send("switch", "b", "f1");
    await h.send("switch", "a", "f2");
    await wait(300);
    assert.deepEqual(h.out.sort(), [
      "switch:a перейшов m1, перейшла f2, перелізло u1",
      "switch:b перейшла f1",
    ]);
  });

  test("порядок дій одного ніка зберігається", async () => {
    const h = setup();
    await h.send("join", null, "m1", "f1");
    await h.send("switch", "a", "m1");
    await h.send("join", null, "m1");
    await h.send("leave", null, "m1");
    await wait(300);
    assert.deepEqual(h.out.map((l) => l.split(":")[0]), ["join", "switch", "join", "leave"]);
  });
});
