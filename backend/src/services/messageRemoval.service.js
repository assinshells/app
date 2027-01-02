import { pool } from "../config/database.js";
import { UserRepository } from "../repositories/user.repository.js";
import { ModActionRepository } from "../repositories/modAction.repository.js";
import { ReportRepository } from "../repositories/report.repository.js";
import { BaseException } from "../exceptions/base.exception.js";
import { SOCKET_EVENTS, dmChannel } from "../constants/chat.constants.js";
import { isStaff } from "../modules/moderation/domain/moderationPolicy.js";

export const AUTHOR_DELETE_MINUTES = 15;

// Одна відповідь для "немає", "чуже" і "пізно": не розкриваємо чужі id.
const denied = () =>
  new BaseException("Повідомлення не можна видалити", 403, "MESSAGE_DELETE_FORBIDDEN");
const isId = (id) => /^\d{1,18}$/.test(String(id));
const WINDOW = `created_at > NOW() - INTERVAL '${AUTHOR_DELETE_MINUTES} minutes'`;

export const MessageRemoval = {
  /** Автор — своє протягом 15 хв; модератор і вище — будь-яке. */
  async room({ id, userId, io }) {
    if (!isId(id)) throw denied();
    const staff = isStaff((await UserRepository.findById(userId))?.role);
    const { rows } = await pool.query(
      `UPDATE messages SET deleted_at = NOW(), deleted_by = $2
        WHERE id = $1 AND deleted_at IS NULL AND ($3 OR (author_id = $2 AND ${WINDOW}))
        RETURNING id, author_id, room`,
      [id, userId, staff],
    );
    const message = rows[0];
    if (!message) throw denied();

    if (message.author_id !== Number(userId)) {
      await ModActionRepository.add({
        actorId: userId, action: "message:delete", targetUserId: message.author_id,
        details: { messageId: String(message.id), room: message.room },
      });
      await ReportRepository.closeByTarget("message", message.id, userId);
    }
    io?.to(message.room).emit(SOCKET_EVENTS.MESSAGE_DELETED, { id: String(message.id), room: message.room });
  },

  /**
   * Особисте: автор — своє протягом 15 хв. byReport — адмін за скаргою
   * (чужу переписку інакше персонал не чіпає).
   */
  async direct({ id, userId, io, byReport = false }) {
    if (!isId(id)) throw denied();
    const { rows } = await pool.query(
      `UPDATE private_messages SET deleted_at = NOW(), deleted_by = $2
        WHERE id = $1 AND deleted_at IS NULL AND ($3 OR (sender_id = $2 AND ${WINDOW}))
        RETURNING id, sender_id, recipient_id`,
      [id, userId, byReport],
    );
    const message = rows[0];
    if (!message) throw denied();

    const [sender, recipient] = await Promise.all(
      [message.sender_id, message.recipient_id].map((uid) => UserRepository.findById(uid)),
    );
    for (const [me, peer] of [[sender, recipient], [recipient, sender]]) {
      io?.to(dmChannel(me.id)).emit(SOCKET_EVENTS.DM_MESSAGE_DELETED, {
        id: String(message.id),
        login: peer.login,
      });
    }
  },
};
