// Заповнює login_key акаунтам, створеним до міграції 0007.
import { pool } from "../config/database.js";
import { loginKey } from "../modules/auth/domain/loginPolicy.js";
import logger from "../config/logger.js";

export async function backfillLoginKeys() {
  // За віком: ключ дістається тому, хто зареєструвався першим.
  const { rows } = await pool.query("SELECT id, login FROM users WHERE login_key IS NULL ORDER BY id");
  const duplicates = [];
  for (const { id, login } of rows) {
    try {
      await pool.query("UPDATE users SET login_key = $2 WHERE id = $1", [id, loginKey(login)]);
    } catch (err) {
      if (err.code !== "23505") throw err;
      duplicates.push(login);
    }
  }
  if (duplicates.length) {
    logger.warn(`Нікнейми-двійники (перевірте вручну): ${duplicates.slice(0, 50).join(", ")}`);
  }
}
