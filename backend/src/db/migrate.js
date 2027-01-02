import { createHash } from "node:crypto";
import { readdir, readFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import path from "node:path";
import logger from "../config/logger.js";

/**
 * Міграційний раннер для PostgreSQL.
 *
 * Правила:
 *  - файли backend/migrations/NNNN_name.sql виконуються у порядку імені;
 *  - кожна міграція — в окремій транзакції разом із записом у
 *    schema_migrations (або все, або нічого);
 *  - застосована міграція незмінна: при розбіжності checksum раннер
 *    зупиняється з помилкою — зміни йдуть новим файлом;
 *  - на час прогону береться pg_advisory_lock: кілька інстансів backend,
 *    що стартують одночасно, виконують міграції по черзі, а не паралельно;
 *  - файл із першим рядком `-- migrate:no-transaction` виконується без
 *    транзакції (потрібно, напр., для CREATE INDEX CONCURRENTLY).
 */

const DEFAULT_DIR = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  "../../migrations",
);
const MIGRATION_FILE = /^\d{4}_[a-z0-9_]+\.sql$/;
// Довільна константа — спільний ключ advisory-блокування "міграції dump".
const ADVISORY_LOCK_KEY = 7_265_001;
const NO_TX_MARKER = "-- migrate:no-transaction";

const checksum = (sql) => createHash("sha256").update(sql).digest("hex");

export async function loadMigrations(dir = DEFAULT_DIR) {
  const files = (await readdir(dir)).filter((f) => f.endsWith(".sql")).sort();
  const invalid = files.filter((f) => !MIGRATION_FILE.test(f));
  if (invalid.length > 0) {
    throw new Error(`Некоректні імена міграцій (очікується NNNN_name.sql): ${invalid.join(", ")}`);
  }

  const migrations = [];
  for (const file of files) {
    const sql = await readFile(path.join(dir, file), "utf8");
    migrations.push({
      version: file.replace(/\.sql$/, ""),
      sql,
      checksum: checksum(sql),
      transactional: !sql.trimStart().startsWith(NO_TX_MARKER),
    });
  }
  return migrations;
}

/**
 * runMigrations(pool, { dir }) -> { applied: string[], skipped: number }.
 * Бере власне з'єднання з пулу на весь час прогону (advisory lock
 * прив'язаний до сесії).
 */
export async function runMigrations(pool, { dir = DEFAULT_DIR } = {}) {
  const migrations = await loadMigrations(dir);
  const client = await pool.connect();
  const applied = [];

  try {
    // Опитування, а не pg_advisory_lock: інстанс, що висить у блокуючому
    // запиті, тримає snapshot, на який чекає CREATE INDEX CONCURRENTLY
    // першого, — і виходить deadlock.
    while (!(await client.query("SELECT pg_try_advisory_lock($1) AS ok", [ADVISORY_LOCK_KEY])).rows[0].ok) {
      await new Promise((resolve) => setTimeout(resolve, 500));
    }

    await client.query(`
      CREATE TABLE IF NOT EXISTS schema_migrations (
        version TEXT PRIMARY KEY,
        checksum TEXT NOT NULL,
        applied_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
      )
    `);

    const { rows } = await client.query("SELECT version, checksum FROM schema_migrations");
    const done = new Map(rows.map((r) => [r.version, r.checksum]));

    for (const m of migrations) {
      if (done.has(m.version)) {
        if (done.get(m.version) !== m.checksum) {
          throw new Error(
            `Міграцію ${m.version} змінено після застосування (checksum не збігається). ` +
              "Застосовані міграції незмінні — додайте нову.",
          );
        }
        continue;
      }

      logger.info(`Застосовуємо міграцію ${m.version}`);
      try {
        if (m.transactional) await client.query("BEGIN");
        await client.query(m.sql);
        await client.query(
          "INSERT INTO schema_migrations (version, checksum) VALUES ($1, $2)",
          [m.version, m.checksum],
        );
        if (m.transactional) await client.query("COMMIT");
      } catch (err) {
        if (m.transactional) await client.query("ROLLBACK").catch(() => {});
        throw new Error(`Міграція ${m.version} не вдалася: ${err.message}`, { cause: err });
      }
      applied.push(m.version);
    }

    return { applied, skipped: migrations.length - applied.length };
  } finally {
    await client.query("SELECT pg_advisory_unlock($1)", [ADVISORY_LOCK_KEY]).catch(() => {});
    client.release();
  }
}
