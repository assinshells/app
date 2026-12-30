import { MessageRepository } from "../repositories/message.repository.js";
import { UserRepository } from "../repositories/user.repository.js";
import { toMessageDto } from "../dto/message.dto.js";
import { MessageValidationException } from "../exceptions/chat.exceptions.js";
import { prepareContent } from "../modules/messaging/application/prepareContent.js";
import { normalizeRefs } from "../modules/messaging/domain/text.js";
import {
  CHAT_ERRORS,
  CHAT_LIMITS,
  DEFAULT_ROOM,
  isValidRoom,
} from "../constants/chat.constants.js";

export const MessageService = {
  validate: (content) =>
    prepareContent(content, {
      maxLength: CHAT_LIMITS.MAX_MESSAGE_LENGTH,
      errors: CHAT_ERRORS,
      invalid: (message) => new MessageValidationException(message),
    }),

  /**
   * sendMessage — валідує і зберігає повідомлення від authorId, повертає
   * готовий до розсилки DTO (без зайвого походу в БД за login — він вже
   * відомий з автентифікованої сесії відправника). Невідома room тихо
   * замінюється на DEFAULT_ROOM — кімнати фіксовані списком на бекенді,
   * клієнт не може завести довільну.
   */
  async sendMessage({ authorId, authorLogin, authorColor, authorBold, authorItalic, text, image: rawImage, refs, room = DEFAULT_ROOM }) {
    const { text: normalized, image } = this.validate({ text, image: rawImage });

    const safeRoom = isValidRoom(room) ? room : DEFAULT_ROOM;

    const created = await MessageRepository.create({
      authorId,
      text: normalized,
      room: safeRoom,
      image,
      refIds: normalizeRefs(refs, CHAT_LIMITS.MAX_REFS),
    });

    return toMessageDto({ ...created, author: authorLogin, color: authorColor, bold: authorBold, italic: authorItalic });
  },

  async getHistory({ room = DEFAULT_ROOM, limit = CHAT_LIMITS.HISTORY_DEFAULT_LIMIT } = {}) {
    const safeRoom = isValidRoom(room) ? room : DEFAULT_ROOM;
    const safeLimit = Math.min(
      Math.max(1, Number(limit) || CHAT_LIMITS.HISTORY_DEFAULT_LIMIT),
      CHAT_LIMITS.HISTORY_MAX_LIMIT,
    );

    const rows = await MessageRepository.findRecent(safeRoom, safeLimit);
    return rows.map(toMessageDto);
  },

  /** Сторінка повідомлень, старіших за before. */
  async getOlder({ room, before }) {
    const size = CHAT_LIMITS.HISTORY_DEFAULT_LIMIT;
    // +1 рядок показує, чи є ще старіші.
    const rows = await MessageRepository.findRecent(room, size + 1, before);
    return { messages: rows.slice(-size).map(toMessageDto), hasMore: rows.length > size };
  },

  async resolveAuthorLogin(userId) {
    const user = await UserRepository.findById(userId);
    return user?.login ?? null;
  },
};