// Транспорт ручної модерації; правила — у modules/moderation.
import { onCommand } from "./command.js";
import { RoomPresence } from "./presence.js";
import { moderationNotifier } from "./moderationNotifier.js";
import { createModeration } from "../modules/moderation/application/moderation.js";
import { RoomAccess } from "../modules/rooms/application/roomAccess.js";
import { UserRepository } from "../repositories/user.repository.js";
import { ModActionRepository } from "../repositories/modAction.repository.js";
import { RoomBanRepository } from "../repositories/roomBan.repository.js";
import { Toxicity } from "../services/toxicity.js";

const moderation = createModeration({
  users: UserRepository,
  bans: RoomBanRepository,
  presence: RoomPresence,
  access: RoomAccess,
  strikes: Toxicity,
});

export function registerModerationSocket(io, socket) {
  const notifier = moderationNotifier(io);
  const on = (event, useCase) =>
    onCommand(socket, event, async (payload, ack) => {
      const input = {
        actorId: socket.data.userId,
        socketId: socket.id,
        login: payload?.login,
        permanent: payload?.permanent === true,
        role: payload?.role,
      };
      const result = await useCase(input, notifier);
      if (result?.success) {
        const target = typeof input.login === "string" && (await UserRepository.findByLogin(input.login));
        await ModActionRepository.add({
          actorId: input.actorId, action: event, targetUserId: target?.id ?? null,
          details: { permanent: input.permanent, role: input.role },
        });
      }
      ack?.(result);
    });

  on("mod:ban", moderation.ban);
  on("mod:unban", moderation.unban);
  on("mod:role", moderation.setRole);
}
