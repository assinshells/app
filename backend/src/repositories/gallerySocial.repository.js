import { pool } from "../config/database.js";

// Непрочитані: чужі коментарі після позначки прочитаного під моїми фото
// або під фото, де я вже коментував (щоб бачити відповіді). $v — глядач.
const unreadSql = (v) => `(
  SELECT COUNT(*)::int FROM user_gallery_comments c
  WHERE c.photo_id = p.id AND c.author_id <> ${v}
    AND NOT EXISTS (SELECT 1 FROM user_blocks ub WHERE ub.blocker_id = ${v} AND ub.blocked_id = c.author_id)
    AND (p.owner_id = ${v} OR EXISTS (
      SELECT 1 FROM user_gallery_comments m WHERE m.photo_id = p.id AND m.author_id = ${v}))
    AND c.id > COALESCE((SELECT last_read_id FROM user_gallery_comment_reads r
                         WHERE r.user_id = ${v} AND r.photo_id = p.id), 0))`;

/** Колонки лічильників для запиту, де фото має аліас p, а глядач — параметр v. */
export const socialColumns = (v) => `
  (SELECT COUNT(*)::int FROM user_gallery_reactions r WHERE r.photo_id = p.id AND r.value = 1) AS likes,
  (SELECT COUNT(*)::int FROM user_gallery_reactions r WHERE r.photo_id = p.id AND r.value = -1) AS dislikes,
  (SELECT value FROM user_gallery_reactions r WHERE r.photo_id = p.id AND r.user_id = ${v}) AS my_reaction,
  (SELECT COUNT(*)::int FROM user_gallery_comments c WHERE c.photo_id = p.id) AS comments,
  ${unreadSql(v)} AS unread,
  EXISTS (SELECT 1 FROM user_blocks b
    WHERE (b.blocker_id = ${v} AND b.blocked_id = p.owner_id)
       OR (b.blocker_id = p.owner_id AND b.blocked_id = ${v})) AS blocked`;

export const GallerySocialRepository = {
  async ownerLogins() {
    const { rows } = await pool.query(
      `SELECT DISTINCT u.login FROM user_gallery_photos p
       JOIN users u ON u.id = p.owner_id WHERE p.status = 'approved'`,
    );
    return rows.map((r) => r.login);
  },

  async stats(photoId, viewerId) {
    const { rows } = await pool.query(
      `SELECT ${socialColumns("$2")} FROM user_gallery_photos p WHERE p.id = $1`,
      [photoId, viewerId],
    );
    return rows[0];
  },

  async setReaction(photoId, userId, value) {
    if (value === 0) {
      await pool.query("DELETE FROM user_gallery_reactions WHERE photo_id = $1 AND user_id = $2", [photoId, userId]);
      return;
    }
    await pool.query(
      `INSERT INTO user_gallery_reactions (photo_id, user_id, value) VALUES ($1, $2, $3)
       ON CONFLICT (photo_id, user_id) DO UPDATE SET value = EXCLUDED.value`,
      [photoId, userId, value],
    );
  },

  /** Останні 200 коментарів фото, від старих до нових. */
  async listComments(photoId) {
    const { rows } = await pool.query(
      `SELECT * FROM (
         SELECT c.id, c.parent_id, c.body, c.created_at, c.author_id, u.login, u.color
         FROM user_gallery_comments c JOIN users u ON u.id = c.author_id
         WHERE c.photo_id = $1 ORDER BY c.id DESC LIMIT 200
       ) t ORDER BY id`,
      [photoId],
    );
    return rows;
  },

  async findComment(id) {
    const { rows } = await pool.query(
      "SELECT id, photo_id, author_id, parent_id FROM user_gallery_comments WHERE id = $1",
      [id],
    );
    return rows[0] ?? null;
  },

  async addComment({ photoId, authorId, parentId, body }) {
    const { rows } = await pool.query(
      `INSERT INTO user_gallery_comments (photo_id, author_id, parent_id, body)
       VALUES ($1, $2, $3, $4) RETURNING id, parent_id, body, created_at, author_id`,
      [photoId, authorId, parentId, body],
    );
    return rows[0];
  },

  async deleteComment(id) {
    await pool.query("DELETE FROM user_gallery_comments WHERE id = $1", [id]);
  },

  /** Позначка прочитаного лише зростає і не виходить за наявні коментарі. */
  async markRead(userId, photoId, lastId) {
    await pool.query(
      `INSERT INTO user_gallery_comment_reads (user_id, photo_id, last_read_id)
       SELECT $1, $2, LEAST($3::bigint, MAX(id)) FROM user_gallery_comments
       WHERE photo_id = $2 HAVING MAX(id) IS NOT NULL
       ON CONFLICT (user_id, photo_id) DO UPDATE
       SET last_read_id = GREATEST(user_gallery_comment_reads.last_read_id, EXCLUDED.last_read_id)`,
      [userId, photoId, lastId],
    );
  },

  async totalUnread(viewerId) {
    const { rows } = await pool.query(
      `SELECT COALESCE(SUM(${unreadSql("$1")}), 0)::int AS unread
       FROM user_gallery_photos p WHERE p.status = 'approved'`,
      [viewerId],
    );
    return rows[0].unread;
  },

  /** Фото з коментарями: спершу з непрочитаними, далі за свіжістю. */
  async listThreads(viewerId) {
    const { rows } = await pool.query(
      `SELECT p.id, p.size, p.status, p.created_at, u.login AS owner_login, u.color AS owner_color,
              ${socialColumns("$1")},
              last.body AS last_body, last.login AS last_login
       FROM user_gallery_photos p
       JOIN users u ON u.id = p.owner_id
       JOIN LATERAL (
         SELECT c.id, c.body, a.login FROM user_gallery_comments c
         JOIN users a ON a.id = c.author_id
         WHERE c.photo_id = p.id AND NOT EXISTS (
           SELECT 1 FROM user_blocks ub WHERE ub.blocker_id = $1 AND ub.blocked_id = c.author_id)
         ORDER BY c.id DESC LIMIT 1
       ) last ON TRUE
       WHERE p.status = 'approved'
       ORDER BY (${unreadSql("$1")} > 0) DESC, last.id DESC
       LIMIT 100`,
      [viewerId],
    );
    return rows;
  },
};
