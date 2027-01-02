import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { createTempDatabase, skipPg } from "./helpers/infra.js";
import { runMigrations, loadMigrations } from "../src/db/migrate.js";

const tableExists = async (pool, name) =>
  (await pool.query("SELECT to_regclass($1) AS t", [name])).rows[0].t !== null;

test("baseline створює схему на порожній БД і фіксує версію", { skip: skipPg }, async () => {
  const db = await createTempDatabase();
  try {
    const first = await runMigrations(db.pool);
    assert.deepEqual(first.applied, ["0000_baseline", "0001_message_refs", "0002_user_token_version", "0003_remove_moderation", "0004_room_bans", "0005_toxicity", "0006_message_image_index", "0007_login_key", "0008_image_retention", "0009_gallery_social", "0010_private_chat_state", "0011_dm_sender_index", "0012_dm_recipient_index", "0013_reports_and_deletion"]);
    for (const t of ["users", "messages", "private_messages", "chat_images", "user_gallery_photos"]) {
      assert.equal(await tableExists(db.pool, t), true, t);
    }
    const second = await runMigrations(db.pool);
    assert.deepEqual(second, { applied: [], skipped: 14 });
    for (const t of ["bans", "room_confinements", "moderator_rooms", "moderation_log"]) {
      assert.equal(await tableExists(db.pool, t), false, t);
    }
  } finally {
    await db.drop();
  }
});

test("РЕГРЕСІЯ: baseline на існуючій БД не перетирає gender='unknown'", { skip: skipPg }, async () => {
  const db = await createTempDatabase();
  try {
    await runMigrations(db.pool);
    await db.pool.query(
      "INSERT INTO users (login, password_hash, gender) VALUES ('anon', 'x', 'unknown')",
    );
    // імітуємо легасі-БД: історію міграцій немає, схема вже є
    await db.pool.query("DROP TABLE schema_migrations");

    await runMigrations(db.pool);

    const { rows } = await db.pool.query("SELECT gender FROM users WHERE login = 'anon'");
    assert.equal(rows[0].gender, "unknown");
  } finally {
    await db.drop();
  }
});

test("одночасний старт двох інстансів: міграція застосовується один раз", { skip: skipPg }, async () => {
  const db = await createTempDatabase();
  try {
    const [a, b] = await Promise.all([runMigrations(db.pool), runMigrations(db.pool)]);
    assert.equal(a.applied.length + b.applied.length, 14);
    const { rows } = await db.pool.query("SELECT count(*)::int AS n FROM schema_migrations");
    assert.equal(rows[0].n, 14);
  } finally {
    await db.drop();
  }
});

test("змінена після застосування міграція відхиляється (checksum)", { skip: skipPg }, async () => {
  const db = await createTempDatabase();
  const dir = await mkdtemp(path.join(tmpdir(), "mig-"));
  try {
    await writeFile(path.join(dir, "0000_one.sql"), "CREATE TABLE t1 (id int);");
    await runMigrations(db.pool, { dir });

    await writeFile(path.join(dir, "0000_one.sql"), "CREATE TABLE t1 (id int, extra int);");
    await assert.rejects(runMigrations(db.pool, { dir }), /змінено після застосування/);
  } finally {
    await db.drop();
  }
});

test("помилка в міграції відкочує її повністю і зупиняє раннер", { skip: skipPg }, async () => {
  const db = await createTempDatabase();
  const dir = await mkdtemp(path.join(tmpdir(), "mig-"));
  try {
    await writeFile(path.join(dir, "0000_ok.sql"), "CREATE TABLE ok_t (id int);");
    await writeFile(
      path.join(dir, "0001_bad.sql"),
      "CREATE TABLE half_t (id int); SELECT * FROM does_not_exist;",
    );
    await writeFile(path.join(dir, "0002_never.sql"), "CREATE TABLE never_t (id int);");

    await assert.rejects(runMigrations(db.pool, { dir }), /0001_bad не вдалася/);

    assert.equal(await tableExists(db.pool, "ok_t"), true);
    assert.equal(await tableExists(db.pool, "half_t"), false, "часткові зміни відкочено");
    assert.equal(await tableExists(db.pool, "never_t"), false, "наступні не виконувались");
    const { rows } = await db.pool.query("SELECT version FROM schema_migrations");
    assert.deepEqual(rows.map((r) => r.version), ["0000_ok"]);
  } finally {
    await db.drop();
  }
});

test("некоректні імена файлів відхиляються", async () => {
  const dir = await mkdtemp(path.join(tmpdir(), "mig-"));
  await writeFile(path.join(dir, "init.sql"), "SELECT 1;");
  await assert.rejects(loadMigrations(dir), /Некоректні імена/);
});
