import { ImageRepository } from "../repositories/image.repository.js";
import { ImageNotFoundException, ImageExpiredException } from "../exceptions/chat.exceptions.js";
import { PrivateMessageRepository } from "../repositories/privateMessage.repository.js";
import { RoomAccess } from "../modules/rooms/application/roomAccess.js";

export const ImageService = {
  /**
   * getForUser — повертає { mime, data } або кидає ImageNotFoundException.
   *
   * Правила доступу:
   *  - scope='room' — будь-який автентифікований користувач (як і сама
   *    стрічка публічної кімнати);
   *  - scope='dm'   — лише відправник (owner_id) і одержувач
   *    (recipient_id). Стороннім повертається ТОЙ САМИЙ 404, що й для
   *    неіснуючого id — не розкриваємо факт існування чужої картинки.
   */
  async getForUser({ id, userId }) {
    if (!/^\d{1,18}$/.test(String(id))) throw new ImageNotFoundException();

    const image = await ImageRepository.findById(id);
    if (!image) throw new ImageNotFoundException();

    if (image.scope === "dm") {
      const uid = Number(userId);
      if (image.dm_deleted || (image.owner_id !== uid && image.recipient_id !== uid)) {
        throw new ImageNotFoundException();
      }
      if (await PrivateMessageRepository.isImageHidden(id, uid)) throw new ImageNotFoundException();
    }

    // Картинка кімнати доступна тим самим, кому доступна її історія.
    if (image.scope === "room") {
      if (!image.room) throw new ImageNotFoundException();
      await RoomAccess.assertCanRead(userId, image.room);
    }

    // Лише після перевірки прав: інакше стороння людина дізналась би, що файл був.
    if (image.purged_at) throw new ImageExpiredException();

    return { mime: image.mime, data: image.data };
  },
};
