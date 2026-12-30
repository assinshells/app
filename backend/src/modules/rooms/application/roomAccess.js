// Єдина перевірка доступу для REST, сокетів і файлів.
import { RoomBanRepository } from "../../../repositories/roomBan.repository.js";
import { RoomLockedException } from "../../../exceptions/chat.exceptions.js";
import { lockFor, resolveRoom, toLocks } from "../domain/roomPolicy.js";

export function createRoomAccess({ bans = RoomBanRepository } = {}) {
  const locksOf = async (userId) => toLocks(await bans.listByUser(userId));

  return {
    locksOf,
    /** Повертає кімнату, яку можна читати, або кидає RoomLockedException. */
    async assertCanRead(userId, requested) {
      const room = resolveRoom(requested);
      if (lockFor(await locksOf(userId), room)) throw new RoomLockedException();
      return room;
    },
  };
}

export const RoomAccess = createRoomAccess();
