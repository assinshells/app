// Транспорт автоматичної модерації; правила — modules/moderation/application/enforceFilter.js.
import { RoomPresence } from "./presence.js";
import { broadcastSystemEvent } from "./broadcast.js";
import { moderationNotifier } from "./moderationNotifier.js";
import { createEnforceFilter } from "../modules/moderation/application/enforceFilter.js";
import { RoomAccess } from "../modules/rooms/application/roomAccess.js";
import { PRISON_ROOM } from "../modules/rooms/domain/roomPolicy.js";
import { Toxicity } from "../services/toxicity.js";
import { ModBot } from "../services/modBot.service.js";
import { UserRepository } from "../repositories/user.repository.js";
import { RoomBanRepository } from "../repositories/roomBan.repository.js";
import { ToxicityRepository } from "../repositories/toxicity.repository.js";

/** Кидає ToxicMessageException, якщо повідомлення не можна публікувати. */
export async function assertClean(io, socket, { room, text, refs }) {
  const { userId, login, gender, color } = socket.data;
  const enforce = createEnforceFilter({
    filter: Toxicity,
    users: UserRepository,
    bans: RoomBanRepository,
    presence: RoomPresence,
    access: RoomAccess,
    refs: ToxicityRepository,
    bot: { get: ModBot.get, say: (to, message) => ModBot.say(io, to, message) },
  });
  await enforce(
    { userId, login, room, text, refIds: refs },
    {
      ...moderationNotifier(io),
      movedToPrison: (from) =>
        broadcastSystemEvent(io, from, { event: "switch", login, gender, color, room: PRISON_ROOM }),
    },
  );
}
