import { pool } from "../config/database.js";

// Звідки береться копія вмісту для кожного типу скарги.
const SOURCES = {
  message: `SELECT m.author_id AS owner_id, m.text, m.room, NULL::int AS recipient_id, i.mime, i.data
              FROM messages m LEFT JOIN chat_images i ON i.id = m.image_id AND i.purged_at IS NULL
             WHERE m.id = $1 AND m.deleted_at IS NULL`,
  dm: `SELECT m.sender_id AS owner_id, m.text, NULL AS room, m.recipient_id, i.mime, i.data
         FROM private_messages m LEFT JOIN chat_images i ON i.id = m.image_id AND i.purged_at IS NULL
        WHERE m.id = $1 AND m.deleted_at IS NULL`,
  photo: `SELECT owner_id, '' AS text, NULL AS room, NULL::int AS recipient_id, mime, data, status
            FROM user_gallery_photos WHERE id = $1`,
  profile: `SELECT id AS owner_id, concat_ws(' · ', display_name, city, about) AS text,
                   NULL AS room, NULL::int AS recipient_id, NULL AS mime, NULL::bytea AS data
              FROM users WHERE id = $1 AND bot_key IS NULL`,
};

export const ReportRepository = {
  async findTarget(type, id) {
    const { rows } = await pool.query(SOURCES[type], [id]);
    return rows[0] ?? null;
  },

  /** false — така відкрита скарга цього користувача вже є. */
  async create({ reporterId, type, targetId, targetUserId, reason, comment, source }) {
    const { rowCount } = await pool.query(
      `INSERT INTO reports (reporter_id, target_type, target_id, target_user_id, reason, comment,
                            snapshot_text, snapshot_mime, snapshot_image)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)
       ON CONFLICT (reporter_id, target_type, target_id) WHERE status = 'open' DO NOTHING`,
      [reporterId, type, targetId, targetUserId, reason, comment, source.text ?? "", source.mime, source.data],
    );
    return rowCount === 1;
  },

  /** Скарги на неповнолітніх — першими, далі старіші. */
  async list(status, limit = 100) {
    const { rows } = await pool.query(
      `SELECT r.id, r.target_type, r.target_id, r.reason, r.comment, r.snapshot_text,
              (r.snapshot_image IS NOT NULL) AS has_image, r.status, r.created_at,
              a.login AS reporter, b.login AS target, c.login AS resolver
         FROM reports r
         LEFT JOIN users a ON a.id = r.reporter_id
         LEFT JOIN users b ON b.id = r.target_user_id
         LEFT JOIN users c ON c.id = r.resolved_by
        WHERE r.status = $1
        ORDER BY (r.reason = 'minor') DESC, r.id
        LIMIT $2`,
      [status, limit],
    );
    return rows;
  },

  async image(id) {
    const { rows } = await pool.query(
      "SELECT snapshot_mime AS mime, snapshot_image AS data FROM reports WHERE id = $1",
      [id],
    );
    return rows[0]?.data ? rows[0] : null;
  },

  /** Атомарно забирає відкриту скаргу: двоє адмінів не виконають дію двічі. */
  async close(id, status, actorId) {
    const { rows } = await pool.query(
      `UPDATE reports SET status = $2, resolved_by = $3, resolved_at = NOW()
        WHERE id = $1 AND status = 'open'
        RETURNING id, target_type, target_id, target_user_id`,
      [id, status, actorId],
    );
    return rows[0] ?? null;
  },

  async closeByTarget(type, targetId, actorId) {
    await pool.query(
      `UPDATE reports SET status = 'resolved', resolved_by = $3, resolved_at = NOW()
        WHERE target_type = $1 AND target_id = $2 AND status = 'open'`,
      [type, targetId, actorId],
    );
  },
};
