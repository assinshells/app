import { pool } from "../config/database.js";

const SELECT_WITH_PARTIES = `
  SELECT pm.id, pm.text, pm.created_at, pm.sender_id, pm.recipient_id, pm.image_id,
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
      `SELECT * FROM (
       (SELECT DISTINCT ON (other_user_id)
         other_user_id,
         other_login,
         other_color,
         text AS last_text,
         has_image,
         created_at AS last_at,
         is_own,
         -- Скалярний корельований підзапит: рахує непрочитані САМЕ від
         -- цього співрозмовника (recipient_id = я, sender_id = він,
         -- read_at ще NULL). Виконується один раз на рядок ПІСЛЯ
         -- DISTINCT ON (тобто рівно раз на діалог, не на кожне
         -- повідомлення) — ціна прийнятна завдяки частковому індексу
         -- idx_private_messages_unread.
         (
           SELECT COUNT(*)::int
           FROM private_messages pm2
           WHERE pm2.recipient_id = $1
             AND pm2.sender_id = conversation.other_user_id
             AND pm2.read_at IS NULL
         ) AS unread_count
       FROM (
         SELECT
           CASE WHEN pm.sender_id = $1 THEN pm.recipient_id ELSE pm.sender_id END AS other_user_id,
           CASE WHEN pm.sender_id = $1 THEN r.login ELSE s.login END AS other_login,
           CASE WHEN pm.sender_id = $1 THEN r.color ELSE s.color END AS other_color,
           pm.id,
           pm.text,
           (pm.image_id IS NOT NULL) AS has_image,
           pm.created_at,
           (pm.sender_id = $1) AS is_own
         FROM private_messages pm
         JOIN users s ON s.id = pm.sender_id
         JOIN users r ON r.id = pm.recipient_id
         WHERE (pm.sender_id = $1 OR pm.recipient_id = $1)
           AND pm.id > COALESCE((SELECT st.cleared_id FROM private_chat_state st
                 WHERE st.user_id = $1 AND st.peer_id =
                   CASE WHEN pm.sender_id = $1 THEN pm.recipient_id ELSE pm.sender_id END), 0)
       ) AS conversation
       -- id DESC як вторинний тай-брейкер: created_at у повідомлень,
       -- вставлених в одній транзакції/тій самій мілісекунді, може
       -- збігтися (NOW() у Postgres фіксується один раз на транзакцію),
       -- id AUTOINCREMENT гарантовано однозначний.
       ORDER BY other_user_id, last_at DESC, id DESC
       )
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
   * clearForUser — "видалити чат у себе". Коли обидва вже видалили ті самі
   * повідомлення, вони (разом із картинками) стираються з БД.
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
    await this.purge(
      userId,
      peerId,
      `(SELECT CASE WHEN COUNT(*) = 2 THEN MIN(cleared_id) ELSE 0 END FROM private_chat_state
        WHERE (user_id = $1 AND peer_id = $2) OR (user_id = $2 AND peer_id = $1))`,
    );
  },

  /** wipeForBoth — стирає всю історію пари; співрозмовнику лишає порожній чат. */
  async wipeForBoth(userId, peerId) {
    const removed = await this.purge(userId, peerId, "9223372036854775807");
    await pool.query("DELETE FROM private_chat_state WHERE user_id = $1 AND peer_id = $2", [userId, peerId]);
    if (removed > 0) {
      await pool.query(
        `INSERT INTO private_chat_state (user_id, peer_id, empty_since) VALUES ($1, $2, NOW())
         ON CONFLICT (user_id, peer_id) DO UPDATE SET empty_since = NOW()`,
        [peerId, userId],
      );
    }
  },

  /** upTo — фіксований SQL-вираз із цього файлу (не ввід користувача). */
  async purge(userId, peerId, upTo) {
    const { rows } = await pool.query(
      `WITH gone AS (
         DELETE FROM private_messages
         WHERE LEAST(sender_id, recipient_id) = LEAST($1::int, $2::int)
           AND GREATEST(sender_id, recipient_id) = GREATEST($1::int, $2::int)
           AND id <= ${upTo}
         RETURNING image_id
       ), images AS (
         DELETE FROM chat_images WHERE id IN (SELECT image_id FROM gone WHERE image_id IS NOT NULL)
       )
       SELECT COUNT(*)::int AS n FROM gone`,
      [userId, peerId],
    );
    return rows[0].n;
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
