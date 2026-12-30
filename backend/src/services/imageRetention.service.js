import { pool } from "../config/database.js";
import logger from "../config/logger.js";

const BATCH = 200;
const INTERVAL_MS = 60 * 60 * 1000;

/** Стирає байти картинок, старших за days діб. Безпечно з кількох інстансів. */
export async function purgeExpiredImages(days, db = pool) {
  let total = 0;
  for (;;) {
    const { rowCount } = await db.query(
      `WITH batch AS (
         SELECT id FROM chat_images
         WHERE purged_at IS NULL AND created_at < NOW() - make_interval(days => $1::int)
         ORDER BY created_at LIMIT $2 FOR UPDATE SKIP LOCKED
       )
       UPDATE chat_images SET data = ''::bytea, purged_at = NOW()
       FROM batch WHERE chat_images.id = batch.id`,
      [days, BATCH],
    );
    total += rowCount;
    if (rowCount < BATCH) return total;
  }
}

/** days = 0 (за замовчуванням) — нічого не видаляється. */
export function startImageRetention(days) {
  if (!days) return;
  const run = () =>
    purgeExpiredImages(days)
      .then((count) => count && logger.info(`Очищено старих зображень: ${count}`))
      .catch((err) => logger.warn(`Очищення зображень не вдалося: ${err.message}`));
  run();
  setInterval(run, INTERVAL_MS).unref();
}
