import { pool } from "../config/database.js";

export const ImageRepository = {
  async findById(id) {
    const { rows } = await pool.query(
      `SELECT i.id, i.owner_id, i.scope, i.recipient_id, i.mime, i.size, i.data, i.purged_at,
              (SELECT m.room FROM messages m WHERE m.image_id = i.id LIMIT 1) AS room
       FROM chat_images i WHERE i.id = $1`,
      [id],
    );
    return rows[0] ?? null;
  },
};
