// Застосування фільтра в чаті: попередження від бота, на третьому — «Бєспрєдєл».
import { RoomPresence } from "./presence.js";
import { broadcastSystemEvent } from "./broadcast.js";
import { evict } from "./moderation.socket.js";
import { RoomAccess } from "../modules/rooms/application/roomAccess.js";
import { Toxicity } from "../services/toxicity.js";
import { STRIKE_LIMIT } from "../services/toxicity.service.js";
import { ModBot } from "../services/modBot.service.js";
import { UserRepository } from "../repositories/user.repository.js";
import { RoomBanRepository } from "../repositories/roomBan.repository.js";
import { ToxicityRepository } from "../repositories/toxicity.repository.js";
import { BaseException } from "../exceptions/base.exception.js";
import { PRISON_ROOM, BAN_MINUTES } from "../services/moderation.rules.js";
import { CHAT_LIMITS, dmChannel } from "../constants/chat.constants.js";
import { CATEGORIES } from "../toxicity/dictionaries.js";
import { botReply } from "../toxicity/replies.js";

export class ToxicMessageException extends BaseException {
  constructor(message) {
    super(message, 422, "TOXIC_MESSAGE");
  }
}

/** Кидає ToxicMessageException, якщо повідомлення не можна публікувати. */
export async function assertClean(io, socket, { room, text, refs }) {
  if (typeof text !== "string" || !text.trim()) return;
  const body = text.slice(0, CHAT_LIMITS.MAX_MESSAGE_LENGTH * 2);

  const ids = (Array.isArray(refs) ? refs : []).map(String).filter((id) => /^\d{1,18}$/.test(id)).slice(0, CHAT_LIMITS.MAX_REFS);
  const refTargets = ids.length
    ? (await ToxicityRepository.authorsOf(room, ids)).filter((login) => login !== socket.data.login)
    : [];
  const mentions = (await RoomPresence.listUsers(room)).map((u) => u.login).filter((l) => l !== socket.data.login);

  const { userId, login } = socket.data;
  const category = await Toxicity.inspect({ userId, room, text: body, mentions, refTargets });
  if (!category) return;

  const strike = await Toxicity.addStrike(userId);
  const { role } = await UserRepository.findById(userId);
  const confine = strike >= STRIKE_LIMIT && role === "user";
  const bot = await ModBot.get();
  const reply = botReply({ login, text: body, category, strike: confine ? 3 : Math.min(strike, 2), botName: bot.login });

  if (!confine) {
    await ModBot.say(io, room, reply);
    throw new ToxicMessageException(
      `Повідомлення не опубліковано (${CATEGORIES[category]}). Попередження ${Math.min(strike, 2)} з 2.`,
    );
  }

  await Toxicity.resetStrikes(userId);
  await RoomBanRepository.add({ userId, room, minutes: BAN_MINUTES, permanent: false, issuedBy: bot.id });
  const locks = await RoomAccess.locksOf(userId);
  await evict(io, userId, locks);
  if (room !== PRISON_ROOM) {
    broadcastSystemEvent(io, room, { event: "switch", login, gender: socket.data.gender, color: socket.data.color, room: PRISON_ROOM });
    await ModBot.say(io, room, reply);
  }
  // і в «Бєспрєдєлі», щоб порушник побачив це в історії кімнати
  await ModBot.say(io, PRISON_ROOM, reply);
  io.to(dmChannel(userId)).emit("mod:locks", { locks, banned: { room, permanent: false } });
  throw new ToxicMessageException(`Ви переведені в «Бєспрєдєл» на ${BAN_MINUTES} хв.`);
}
