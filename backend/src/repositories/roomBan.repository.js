import { pool } from "../config/database.js";

export const RoomBanRepository = {
  async listByUser(userId) {
    const { rows } = await pool.query(
      "SELECT room, until, permanent FROM room_bans WHERE user_id = $1",
      [userId],
    );
    return rows;
  },

  // Звичайний бан не послаблює вже виданий +бан (permanent OR ...).
  async add({ userId, room, minutes, permanent, issuedBy }) {
    await pool.query(
      `INSERT INTO room_bans (user_id, room, until, permanent, issued_by)
       VALUES ($1, $2, NOW() + make_interval(mins => $3), $4, $5)
       ON CONFLICT (user_id, room) DO UPDATE SET until = EXCLUDED.until,
         permanent = room_bans.permanent OR EXCLUDED.permanent,
         issued_by = EXCLUDED.issued_by`,
      [userId, room, minutes, permanent, issuedBy],
    );
  },

  async lift(userId, includePermanent) {
    await pool.query(
      "DELETE FROM room_bans WHERE user_id = $1 AND (permanent = FALSE OR $2)",
      [userId, includePermanent],
    );
  },
};
