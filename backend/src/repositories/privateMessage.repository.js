import { pool } from "../config/database.js";

const SELECT_WITH_PARTIES = `
  SELECT pm.id, pm.text, pm.created_at, pm.sender_id, pm.recipient_id, pm.image_id, pm.deleted_at,
         s.login AS sender_login, s.color AS sender_color,
         r.login AS recipient_login
  FROM private_messages pm
  JOIN users s ON s.id = pm.sender_id
  JOIN users r ON r.id = pm.recipient_id
`;

export const PrivateMessageRepository = {
  async create({ senderId, recipientId, text, image = null }) {
    if (!image) {
      const { rows } = await pool.query(
        `INSERT INTO private_messages (sender_id, recipient_id, text)
         VALUES ($1, $2, $3)
         RETURNING id, text, created_at, sender_id, recipient_id, image_id`,
        [senderId, recipientId, text],
      );
      return rows[0];
    }

    // Картинка + повідомлення — один атомарний запит (див. коментар у
    // message.repository.js). scope='dm' і recipient_id обмежують доступ
    // до файлу двома учасниками діалогу (services/image.service.js).
    const { rows } = await pool.query(
      `WITH img AS (
         INSERT INTO chat_images (owner_id, scope, recipient_id, mime, size, data)
         VALUES ($1, 'dm', $2, $3, $4, $5)
         RETURNING id
       )
       INSERT INTO private_messages (sender_id, recipient_id, text, image_id)
       VALUES ($1, $2, $6, (SELECT id FROM img))
       RETURNING id, text, created_at, sender_id, recipient_id, image_id`,
      [senderId, recipientId, image.mime, image.size, image.data, text],
    );
    return rows[0];
  },

  /**
   * findConversation — усе листування між двома КОНКРЕТНИМИ людьми
   * (в обидва боки), останні `limit` повідомлень у хронологічному
   * порядку (старі -> нові), готові до прямого рендеру. userIdA/
   * userIdB не обов'язково мають бути відсортовані — порівнюються в
   * обидва боки, порядок аргументів не важливий (див. idx_private_messages_pair
   * у 0000_baseline.sql, який побудований через LEAST/GREATEST саме під цей
   * запит).
   */
  async findConversation(userIdA, userIdB, limit = 50, before = null) {
    // Курсор мусить належати цьому ж діалогу.
    const cursor = `(SELECT created_at FROM private_messages WHERE id = $4
      AND LEAST(sender_id, recipient_id) = LEAST($1::int, $2::int)
      AND GREATEST(sender_id, recipient_id) = GREATEST($1::int, $2::int))`;
    const older = before
      ? `AND pm.created_at <= ${cursor} AND (pm.created_at, pm.id) < (${cursor}, $4::bigint)`
      : "";
    const { rows } = await pool.query(
      `${SELECT_WITH_PARTIES}
       WHERE LEAST(pm.sender_id, pm.recipient_id) = LEAST($1::int, $2::int)
         AND GREATEST(pm.sender_id, pm.recipient_id) = GREATEST($1::int, $2::int)
         AND pm.id > COALESCE((SELECT cleared_id FROM private_chat_state
                                WHERE user_id = $1 AND peer_id = $2), 0)
         ${older}
       ORDER BY pm.created_at DESC, pm.id DESC
       LIMIT $3`,
      before ? [userIdA, userIdB, limit, before] : [userIdA, userIdB, limit],
    );
    return rows.reverse();
  },

  /**
   * findConversationsList — по одному "останньому повідомленню" на
   * кожного співрозмовника, з яким userId коли-небудь писав/отримував,
   * для списку діалогів у DirectMessagesModal (вертикальні вкладки).
   * DISTINCT ON + сортування всередині тієї самої колонки — стандартний
   * Postgres-патерн "останній запис у кожній групі" без віконних функцій.
   */
  async findConversationsList(userId, limit = 50) {
    const { rows } = await pool.query(
      // Дві гілки замість "sender_id = $1 OR recipient_id = $1": кожна йде
      // своїм індексом, а не читає всю таблицю.
      `WITH mine AS (
         SELECT recipient_id AS peer_id, MAX(id) AS last_id
           FROM private_messages WHERE sender_id = $1 GROUP BY recipient_id
         UNION ALL
         SELECT sender_id, MAX(id)
           FROM private_messages WHERE recipient_id = $1 GROUP BY sender_id
       ), latest_ids AS (
         SELECT m.peer_id, MAX(m.last_id) AS last_id,
                COALESCE(MAX(st.cleared_id), 0) AS cleared_id
           FROM mine m
           LEFT JOIN private_chat_state st ON st.user_id = $1 AND st.peer_id = m.peer_id
          GROUP BY m.peer_id
         HAVING MAX(m.last_id) > COALESCE(MAX(st.cleared_id), 0)
       )
       SELECT * FROM (
       (SELECT
         c.peer_id AS other_user_id,
         u.login AS other_login,
         u.color AS other_color,
         CASE WHEN pm.deleted_at IS NULL THEN pm.text ELSE 'Повідомлення видалено' END AS last_text,
         (pm.image_id IS NOT NULL AND pm.deleted_at IS NULL) AS has_image,
         pm.created_at AS last_at,
         (pm.sender_id = $1) AS is_own,
         (SELECT COUNT(*)::int FROM private_messages pm2
           WHERE pm2.recipient_id = $1 AND pm2.sender_id = c.peer_id
             AND pm2.read_at IS NULL AND pm2.deleted_at IS NULL AND pm2.id > c.cleared_id) AS unread_count
       FROM latest_ids c
       JOIN private_messages pm ON pm.id = c.last_id
       JOIN users u ON u.id = c.peer_id)
       UNION ALL
       -- порожні чати, історію яких стер співрозмовник
       SELECT st.peer_id, u.login, u.color, NULL, FALSE, st.empty_since, FALSE, 0
       FROM private_chat_state st JOIN users u ON u.id = st.peer_id
       WHERE st.user_id = $1 AND st.empty_since IS NOT NULL
         AND NOT EXISTS (SELECT 1 FROM private_messages pm
           WHERE LEAST(pm.sender_id, pm.recipient_id) = LEAST($1::int, st.peer_id)
             AND GREATEST(pm.sender_id, pm.recipient_id) = GREATEST($1::int, st.peer_id)
             AND pm.id > st.cleared_id)
       ) AS latest
       ORDER BY last_at DESC
       LIMIT $2`,
      [userId, limit],
    );
    return rows;
  },

  /**
   * clearForUser — "видалити чат у себе". Повідомлення й картинки лишаються
   * в БД: змінюється лише межа, з якої їх бачить цей користувач.
   */
  async clearForUser(userId, peerId) {
    await pool.query(
      `INSERT INTO private_chat_state (user_id, peer_id, cleared_id)
       SELECT $1, $2, COALESCE(MAX(id), 0) FROM private_messages
       WHERE LEAST(sender_id, recipient_id) = LEAST($1::int, $2::int)
         AND GREATEST(sender_id, recipient_id) = GREATEST($1::int, $2::int)
       ON CONFLICT (user_id, peer_id) DO UPDATE
       SET cleared_id = GREATEST(private_chat_state.cleared_id, EXCLUDED.cleared_id),
           empty_since = NULL`,
      [userId, peerId],
    );
  },

  /** Чи прихована від користувача картинка приватного повідомлення. */
  async isImageHidden(imageId, userId) {
    const { rows } = await pool.query(
      `SELECT 1 FROM private_messages pm
       JOIN private_chat_state st ON st.user_id = $2 AND st.peer_id =
         CASE WHEN pm.sender_id = $2 THEN pm.recipient_id ELSE pm.sender_id END
       WHERE pm.image_id = $1 AND pm.id <= st.cleared_id`,
      [imageId, userId],
    );
    return rows.length > 0;
  },

  /**
   * markConversationAsRead — позначає прочитаними всі вхідні повідомлення
   * від конкретного співрозмовника (otherUserId -> userId), яким ще не
   * проставлено read_at. Викликається при dm:open (історію відкрили —
   * значить побачили) і при явному dm:read (повідомлення прийшло live,
   * поки діалог уже й так дивляться, див. dm.socket.js). Ідемпотентно:
   * WHERE read_at IS NULL — повторний виклик нічого зайвого не чіпає.
   */
  async markConversationAsRead(userId, otherUserId) {
    await pool.query(
      `UPDATE private_messages
       SET read_at = NOW()
       WHERE recipient_id = $1 AND sender_id = $2 AND read_at IS NULL`,
      [userId, otherUserId],
    );
  },
};
