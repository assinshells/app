import { test } from "node:test";
import assert from "node:assert/strict";
import { loginKey, newLoginProblem } from "../src/modules/auth/domain/loginPolicy.js";

test("схожі на вигляд ніки мають один ключ", () => {
  for (const twin of ["Alice", "alice\u200b", "аlісе", "ＡＬＩＣＥ"]) assert.equal(loginKey(twin), loginKey("alice"), twin);
  assert.notEqual(loginKey("alice"), loginKey("alisa"));
});

test("правила нового нікнейма", () => {
  for (const good of ["vasya_99", "Мар'яна", "Саша XXX", "j.doe", "Їжак-2"]) assert.equal(newLoginProblem(good), null, good);
  for (const bad of ["аdmin", "Superadmin", "Фільтр", "alice\u200b", "a  b", "vаsya", "<b>", "😀😀😀", "ｖａｓｙａ"]) {
    assert.ok(newLoginProblem(bad), bad);
  }
});
