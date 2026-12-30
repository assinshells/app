import { test } from "node:test";
import assert from "node:assert/strict";
import { assertStrongSecrets } from "../src/config/env.js";

const good = {
  NODE_ENV: "production",
  JWT_ACCESS_SECRET: "a".repeat(64),
  JWT_REFRESH_SECRET: "b".repeat(64),
  SUPERADMIN_PASSWORD: "long-unique-password",
};

test("production не стартує зі слабкими секретами", () => {
  assert.doesNotThrow(() => assertStrongSecrets(good));
  for (const patch of [
    { JWT_ACCESS_SECRET: "change-me-access-secret" },
    { JWT_REFRESH_SECRET: good.JWT_ACCESS_SECRET },
    { SUPERADMIN_PASSWORD: undefined },
    { SUPERADMIN_PASSWORD: "ChangeMe123!" },
  ]) {
    assert.throws(() => assertStrongSecrets({ ...good, ...patch }), JSON.stringify(patch));
  }
  assert.doesNotThrow(() => assertStrongSecrets({ NODE_ENV: "development" }));
});
