import "dotenv/config";
import { pool } from "../config/database.js";
import { runMigrations } from "./migrate.js";
import logger from "../config/logger.js";

// npm run migrate — застосувати міграції й вийти (CI, ручний деплой).
try {
  const { applied, skipped } = await runMigrations(pool);
  logger.info(`Міграції: застосовано ${applied.length}, уже були ${skipped}`);
  await pool.end();
} catch (err) {
  logger.error(err.message);
  await pool.end().catch(() => {});
  process.exit(1);
}
