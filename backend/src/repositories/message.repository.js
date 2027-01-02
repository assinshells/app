import { pool } from "../config/database.js";
import { DEFAULT_ROOM } from "../constants/chat.constants.js";

// Посилання "m" у вигляді [{id, timestamp}] — лише з тієї ж кімнати.
const REFS_JSON = `
  (SELECT COALESCE(json_agg(json_build_object(
            'id', r.id::text,
            'timestamp', floor(extract(epoch FROM r.created_at) * 1000)
          ) ORDER BY array_position(m.ref_ids, r.id)), '[]'::json)
     FROM messages r
    WHERE r.id = ANY(m.ref_ids) AND r.room = m.room) AS refs
`;

// Залишає з переданих ID лише наявні повідомлення цієї кімнати.
const validRefs = (idsParam, roomParam) => `
  ARRAY(SELECT id FROM messages
         WHERE id = ANY(${idsParam}::bigint[]) AND room = ${roomParam}::varchar
         ORDER BY array_position(${idsParam}::bigint[], id))
`;

const SELECT_WITH_AUTHOR = `
  SELECT m.id, m.text, m.created_at, m.author_id, m.room, m.image_id, m.deleted_at,
         u.login AS author_login, u.color AS author_color,
         u.bot_key AS author_bot, u.text_bold AS author_bold, u.text_italic AS author_italic,
         ${REFS_JSON}
  FROM messages m
  JOIN users u ON u.id = m.author_id
`;

export const MessageRepository = {
  /**
   * create — зберігає повідомлення. Якщо є image ({data, mime, size}),
   * картинка і повідомлення вставляються ОДНИМ запитом (CTE) — атомарно,
   * без "осиротілих" зображень, якщо вставка повідомлення впаде.
   */
  async create({ authorId, text, room = DEFAULT_ROOM, image = null, refIds = [] }) {
    if (!image) {
      const { rows } = await pool.query(
        `INSERT INTO messages AS m (author_id, room, text, ref_ids)
         VALUES ($1, $2::varchar, $3, ${validRefs("$4", "$2")})
         RETURNING id, text, created_at, author_id, room, image_id, ${REFS_JSON}`,
        [authorId, room, text, refIds],
      );
      return rows[0];
    }

    const { rows } = await pool.query(
      `WITH img AS (
         INSERT INTO chat_images (owner_id, scope, mime, size, data)
         VALUES ($1, 'room', $2, $3, $4)
         RETURNING id
       )
       INSERT INTO messages AS m (author_id, room, text, image_id, ref_ids)
       VALUES ($1, $5::varchar, $6, (SELECT id FROM img), ${validRefs("$7", "$5")})
       RETURNING id, text, created_at, author_id, room, image_id, ${REFS_JSON}`,
      [authorId, image.mime, image.size, image.data, room, text, refIds],
    );
    return rows[0];
  },

  /**
   * findRecent — останні `limit` повідомлень room у хронологічному
   * порядку (старі -> нові), готові до прямого рендеру в стрічці.
   */
  async findRecent(room = DEFAULT_ROOM, limit = 50, before = null) {
    // Курсор — id найстарішого вже показаного повідомлення цієї ж кімнати.
    const cursor = "(SELECT created_at FROM messages WHERE id = $3 AND room = $1)";
    const older = before
      ? `AND m.created_at <= ${cursor} AND (m.created_at, m.id) < (${cursor}, $3::bigint)`
      : "";
    const { rows } = await pool.query(
      `${SELECT_WITH_AUTHOR}
       WHERE m.room = $1 ${older}
       ORDER BY m.created_at DESC, m.id DESC
       LIMIT $2`,
      before ? [room, limit, before] : [room, limit],
    );
    return rows.reverse();
  },
};