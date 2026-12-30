import { pool } from "../config/database.js";
import { loginKey } from "../modules/auth/domain/loginPolicy.js";

export const ToxicityRepository = {
  async load() {
    const [words, rules] = await Promise.all([
      pool.query("SELECT room, word, category, allow FROM mod_words ORDER BY room, word"),
      pool.query("SELECT room, category, enabled FROM mod_room_rules"),
    ]);
    return { words: words.rows, rules: rules.rows };
  },
  async saveWord({ room, word, category, allow }) {
    await pool.query(
      `INSERT INTO mod_words (room, word, category, allow) VALUES ($1, $2, $3, $4)
       ON CONFLICT (room, word) DO UPDATE SET category = EXCLUDED.category, allow = EXCLUDED.allow`,
      [room, word, category, allow],
    );
  },
  async removeWord(room, word) {
    const { rowCount } = await pool.query("DELETE FROM mod_words WHERE room = $1 AND word = $2", [room, word]);
    return rowCount > 0;
  },
  async setRule(room, category, enabled) {
    await pool.query(
      `INSERT INTO mod_room_rules (room, category, enabled) VALUES ($1, $2, $3)
       ON CONFLICT (room, category) DO UPDATE SET enabled = EXCLUDED.enabled`,
      [room, category, enabled],
    );
  },
  async authorsOf(room, ids) {
    const { rows } = await pool.query(
      `SELECT DISTINCT u.login FROM messages m JOIN users u ON u.id = m.author_id
        WHERE m.room = $1 AND m.id = ANY($2::bigint[])`,
      [room, ids],
    );
    return rows.map((r) => r.login);
  },
  async findBot(key) {
    const { rows } = await pool.query("SELECT id, login, color FROM users WHERE bot_key = $1", [key]);
    return rows[0] ?? null;
  },
  async markBot(id, key) {
    await pool.query("UPDATE users SET bot_key = $2 WHERE id = $1", [id, key]);
  },
  async renameBot(key, login) {
    try {
      const { rowCount } = await pool.query(
        "UPDATE users SET login = $2, login_key = $3 WHERE bot_key = $1",
        [key, login, loginKey(login)],
      );
      return rowCount > 0;
    } catch (err) {
      if (err.code === "23505") return false;
      throw err;
    }
  },
};
