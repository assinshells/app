import { DEFAULT_COLOR } from "../constants/auth.constants.js";
import { QUIZ_BOT_LOGIN } from "../constants/quiz.constants.js";

/**
 * @typedef {Object} MessageDto
 * @property {string} id
 * @property {string} author - login автора повідомлення
 * @property {string} text
 * @property {number} timestamp - unix ms, сумісно з formatMessageTime на фронтенді
 * @property {string} room
 * @property {{id: string, timestamp: number}[]} refs - повідомлення, на які посилається це
 * @property {{id: string}|null} image - вкладення (саме зображення завантажується
 *   окремо за GET /api/images/:id, у повідомленні лише його id)
 * @property {boolean} isBot - повідомлення бота вікторини (фронтенд виділяє його стилем)
 * @property {boolean} isModerator - повідомлення бота-смотрящого
 * @property {string} color - колір повідомлення/ніка автора на момент відправлення,
 *   одне з COLOR_OPTIONS (constants/auth.constants.js — повний спектр з 20 відтінків)
 * @property {boolean} bold - жирний текст автора (users.text_bold)
 * @property {boolean} italic - курсивний текст автора (users.text_italic)
 */

const hideDeleted = (row, dto) =>
  row.deleted_at ? { ...dto, text: "", image: null, refs: [], deleted: true } : dto;

export const toMessageDto = (row) => hideDeleted(row, {
  id: String(row.id),
  author: row.author_login ?? row.author,
  text: row.text,
  timestamp: new Date(row.created_at).getTime(),
  room: row.room,
  refs: (row.refs ?? []).map((ref) => ({ id: String(ref.id), timestamp: Number(ref.timestamp) })),
  image: row.image_id ? { id: String(row.image_id) } : null,
  color: row.author_color ?? row.color ?? DEFAULT_COLOR,
  bold: Boolean(row.author_bold ?? row.bold),
  italic: Boolean(row.author_italic ?? row.italic),
  isModerator: row.author_bot === "moderator" || Boolean(row.isModerator),
  isBot: Boolean(row.author_bot || row.isBot) || (row.author_login ?? row.author) === QUIZ_BOT_LOGIN,
});
