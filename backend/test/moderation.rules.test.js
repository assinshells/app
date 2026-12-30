import test from "node:test";
import assert from "node:assert/strict";
import { toLocks, lockFor } from "../src/modules/rooms/domain/roomPolicy.js";
import { canBan, canSetRole } from "../src/modules/moderation/domain/moderationPolicy.js";

const now = Date.now();
const row = (permanent, ms) => ({ room: "kyiv", until: new Date(now + ms), permanent });

test("бан закриває все, крім Бєспрєдєлу, і спливає", () => {
  const locks = toLocks([row(false, 1000)], now);
  assert.ok(lockFor(locks, "general", now));
  assert.equal(lockFor(locks, "bespredel", now), null);
  assert.equal(lockFor(locks, "kyiv", now + 2000), null);
});

test("+бан тримає кімнату й після терміну", () => {
  const locks = toLocks([row(true, -1)], now);
  assert.equal(lockFor(locks, "kyiv", now).permanent, true);
  assert.equal(lockFor(locks, "general", now), null);
});

test("ієрархія прав", () => {
  assert.equal(canBan("moderator", "admin"), false);
  assert.equal(canSetRole("admin", "user", "moderator"), true);
  assert.equal(canSetRole("admin", "user", "admin"), false);
});
