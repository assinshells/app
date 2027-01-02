import { pool } from "../config/database.js";
import logger from "../config/logger.js";

export const ModActionRepository = {
  /** Запис у журнал не повинен ламати саму дію. */
  async add({ actorId, action, targetUserId = null, details = {} }) {
    try {
      await pool.query(
        "INSERT INTO mod_actions (actor_id, action, target_user_id, details) VALUES ($1, $2, $3, $4)",
        [actorId, action, targetUserId, details],
      );
    } catch (err) {
      logger.error(`Журнал модерації: ${action}: ${err.message}`);
    }
  },

  async list(before, limit = 50) {
    const { rows } = await pool.query(
      `SELECT a.id, a.action, a.details, a.created_at, u.login AS actor, t.login AS target
         FROM mod_actions a
         LEFT JOIN users u ON u.id = a.actor_id
         LEFT JOIN users t ON t.id = a.target_user_id
        WHERE $1::bigint IS NULL OR a.id < $1
        ORDER BY a.id DESC LIMIT $2`,
      [before, limit],
    );
    return rows;
  },
};
