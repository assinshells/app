// Бот-смотрящий (за замовчуванням «Безхатько»). Ім'я зберігається в users,
// тому перейменування командою переживає рестарт і видно всім інстансам.
import crypto from "node:crypto";
import { UserRepository } from "../repositories/user.repository.js";
import { MessageRepository } from "../repositories/message.repository.js";
import { ToxicityRepository } from "../repositories/toxicity.repository.js";
import { PasswordProvider } from "../providers/password.provider.js";
import { GENDER_VALUES } from "../constants/auth.constants.js";
import { SOCKET_EVENTS } from "../constants/chat.constants.js";
import { toMessageDto } from "../dto/message.dto.js";
import logger from "../config/logger.js";

const KEY = "moderator";
const DEFAULT_NAME = process.env.MOD_BOT_LOGIN || "Безхатько";

export async function ensureModBot() {
  if (await ToxicityRepository.findBot(KEY)) return;
  // Нік міг уже зайняти користувач — чужий акаунт ботом не стає.
  const login = (await UserRepository.findByLogin(DEFAULT_NAME))
    ? `${DEFAULT_NAME}_${crypto.randomBytes(2).toString("hex")}`
    : DEFAULT_NAME;
  const passwordHash = await PasswordProvider.hash(crypto.randomBytes(32).toString("hex"));
  const created = await UserRepository.create({ login, passwordHash, gender: GENDER_VALUES.UNKNOWN, color: "brown", system: true });
  // null — інший інстанс створив бота першим
  if (created) await ToxicityRepository.markBot(created.id, KEY);
  logger.info(`Заведено бота-смотрящого "${login}"`);
}

export const ModBot = {
  get: () => ToxicityRepository.findBot(KEY),
  rename: (login) => ToxicityRepository.renameBot(KEY, login),
  async say(io, room, text) {
    const bot = await ToxicityRepository.findBot(KEY);
    if (!bot) return;
    const created = await MessageRepository.create({ authorId: bot.id, text, room });
    io.to(room).emit(SOCKET_EVENTS.MESSAGE_NEW, toMessageDto({ ...created, author: bot.login, color: bot.color, isBot: true, isModerator: true }));
  },
};
