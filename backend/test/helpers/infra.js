import { randomUUID } from "node:crypto";

/**
 * Інтеграційні тести ходять у реальні Redis/PostgreSQL. Адреси задаються
 * змінними середовища; без них відповідні тести пропускаються (skip), тож
 * `npm test` лишається зеленим на машині без інфраструктури.
 *
 *   TEST_REDIS_URL=redis://127.0.0.1:6379
 *   TEST_DATABASE_URL=postgresql://user:pass@127.0.0.1:5432/postgres
 *     (користувач має право CREATE DATABASE — кожен тест створює власну БД)
 *
 * Не вказуйте адреси робочого Redis: тести видаляють ключі своїх префіксів.
 */
export const TEST_REDIS_URL = process.env.TEST_REDIS_URL;
export const TEST_DATABASE_URL = process.env.TEST_DATABASE_URL;

// У CI пропущений інтеграційний тест — це помилка, а не успіх.
if (process.env.REQUIRE_INFRA && !(TEST_REDIS_URL && TEST_DATABASE_URL)) {
  throw new Error("REQUIRE_INFRA задано, але немає TEST_REDIS_URL / TEST_DATABASE_URL");
}

export const skipRedis = TEST_REDIS_URL ? false : "TEST_REDIS_URL не задано";
export const skipPg = TEST_DATABASE_URL ? false : "TEST_DATABASE_URL не задано";

const OWN_PREFIXES = ["presence:", "rl:", "mod:", "quiz:", "session:", "quota:", "antispam:", "login_fail:", "reg_start_ip:"];

/** Підключає singleton-клієнт проєкту до тестового Redis і чистить свої ключі. */
export async function connectTestRedis() {
  process.env.REDIS_URL = TEST_REDIS_URL;
  const mod = await import("../../src/config/redis.js");
  await mod.connectRedis();
  await clearOwnKeys(mod.redisClient);
  return mod;
}

export async function clearOwnKeys(redis) {
  for (const prefix of OWN_PREFIXES) {
    for await (const keys of redis.scanIterator({ MATCH: `${prefix}*`, COUNT: 200 })) {
      const list = Array.isArray(keys) ? keys : [keys];
      if (list.length > 0) await redis.del(list);
    }
  }
}

/** Створює окрему БД для тесту; повертає { pool, url, drop }. */
export async function createTempDatabase() {
  const pg = (await import("pg")).default;
  const admin = new pg.Client({ connectionString: TEST_DATABASE_URL });
  await admin.connect();
  const name = `dump_test_${randomUUID().replaceAll("-", "").slice(0, 12)}`;
  await admin.query(`CREATE DATABASE ${name}`);

  const url = new URL(TEST_DATABASE_URL);
  url.pathname = `/${name}`;
  const pool = new pg.Pool({ connectionString: url.toString(), max: 5 });
  // DROP DATABASE ... FORCE обриває з'єднання, які пул ще закриває; це
  // штатне при очищенні й не має валити тест через необроблений 'error'.
  pool.on("error", () => {});

  return {
    pool,
    name,
    async drop() {
      await pool.end();
      await sleep(50);
      await admin.query(`DROP DATABASE IF EXISTS ${name} WITH (FORCE)`);
      await admin.end();
    },
  };
}

export const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
