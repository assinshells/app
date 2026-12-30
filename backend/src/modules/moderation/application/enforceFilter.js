import { PRISON_ROOM } from "../../rooms/domain/roomPolicy.js";
import { BAN_MINUTES } from "../domain/moderationPolicy.js";
import { ToxicMessageException } from "../../../exceptions/chat.exceptions.js";
import { CHAT_LIMITS } from "../../../constants/chat.constants.js";
import { CATEGORIES } from "../../../toxicity/dictionaries.js";
import { botReply } from "../../../toxicity/replies.js";
import { STRIKE_LIMIT } from "../../../services/toxicity.service.js";

/**
 * Автоматична модерація: попередження від бота, на третьому — «Бєспрєдєл».
 * Повертається мовчки, якщо повідомлення можна публікувати, інакше кидає
 * ToxicMessageException. notifier — { evict, locksChanged, movedToPrison(room) }.
 */
export function createEnforceFilter({ filter, users, bans, presence, access, refs, bot }) {
  return async function enforceFilter({ userId, login, room, text, refIds }, notifier) {
    if (typeof text !== "string" || !text.trim()) return;
    const body = text.slice(0, CHAT_LIMITS.MAX_MESSAGE_LENGTH * 2);

    const ids = (Array.isArray(refIds) ? refIds : [])
      .map(String)
      .filter((id) => /^\d{1,18}$/.test(id))
      .slice(0, CHAT_LIMITS.MAX_REFS);
    const refTargets = ids.length ? (await refs.authorsOf(room, ids)).filter((l) => l !== login) : [];
    const mentions = (await presence.listUsers(room)).map((u) => u.login).filter((l) => l !== login);

    const category = await filter.inspect({ userId, room, text: body, mentions, refTargets });
    if (!category) return;

    const strike = await filter.addStrike(userId);
    const { role } = await users.findById(userId);
    const confine = strike >= STRIKE_LIMIT && role === "user";
    const moderator = await bot.get();
    const reply = botReply({
      login, text: body, category,
      strike: confine ? 3 : Math.min(strike, 2),
      botName: moderator.login,
    });

    if (!confine) {
      await bot.say(room, reply);
      throw new ToxicMessageException(
        `Повідомлення не опубліковано (${CATEGORIES[category]}). Попередження ${Math.min(strike, 2)} з 2.`,
      );
    }

    await filter.resetStrikes(userId);
    await bans.add({ userId, room, minutes: BAN_MINUTES, permanent: false, issuedBy: moderator.id });
    const locks = await access.locksOf(userId);
    await notifier.evict(userId, locks);
    if (room !== PRISON_ROOM) {
      notifier.movedToPrison(room);
      await bot.say(room, reply);
    }
    // і в «Бєспрєдєлі», щоб порушник побачив це в історії кімнати
    await bot.say(PRISON_ROOM, reply);
    notifier.locksChanged(userId, { locks, banned: { room, permanent: false } });
    throw new ToxicMessageException(`Ви переведені в «Бєспрєдєл» на ${BAN_MINUTES} хв.`);
  };
}
