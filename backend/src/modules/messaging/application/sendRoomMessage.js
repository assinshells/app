import { ImageProcessor } from "../../../providers/imageProcessor.js";
const ROOM_REQUIRED = Object.freeze({
  code: "ROOM_REQUIRED",
  message: "Спочатку потрібно приєднатися до кімнати",
});

/**
 * Повідомлення в кімнату. Порядок кроків важливий:
 *  1. команда фільтра не стає повідомленням;
 *  2. вміст перевіряється першим — відхилене не дає Strike і не йде в антиспам;
 *  3. фільтр ДО антиспаму, інакше повтор мату відсіявся б як дублікат;
 *  4. збереження і публікація.
 *
 * ports: handleCommand, moderate, publish. Повертає { rejected } або { message }.
 */
export function createSendRoomMessage({ messages, antiSpam, imageQuota, images = ImageProcessor }) {
  return async function sendRoomMessage({ author, room, text, image, refs }, ports) {
    // room — лише серверний стан сокета, ніколи не з payload.
    if (!room) return { rejected: ROOM_REQUIRED };
    if (await ports.handleCommand({ room, text })) return {};

    const content = messages.validate({ text, image });
    await ports.moderate({ room, text, refs });
    await antiSpam.assertAllowed({ userId: author.id, scope: room, text });

    // Після антиспаму: перекодування дороге. У сховище йде лише результат.
    const picture = content.image ? await images.sanitize(content.image) : null;
    const release = picture
      ? await imageQuota.reserve(author.id, picture.size)
      : null;
    let message;
    try {
      message = await messages.sendMessage({
        authorId: author.id,
        authorLogin: author.login,
        authorColor: author.color,
        authorBold: author.bold,
        authorItalic: author.italic,
        text,
        image: picture?.data,
        refs,
        room,
      });
    } catch (err) {
      await release?.();
      throw err;
    }
    // Відправник теж отримує розсилку: id і час — лише серверні.
    ports.publish(room, message);
    return { message };
  };
}
