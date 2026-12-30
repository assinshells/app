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
export function createSendRoomMessage({ messages, antiSpam }) {
  return async function sendRoomMessage({ author, room, text, image, refs }, ports) {
    // room — лише серверний стан сокета, ніколи не з payload.
    if (!room) return { rejected: ROOM_REQUIRED };
    if (await ports.handleCommand({ room, text })) return {};

    messages.validate({ text, image });
    await ports.moderate({ room, text, refs });
    await antiSpam.assertAllowed({ userId: author.id, scope: room, text });

    const message = await messages.sendMessage({
      authorId: author.id,
      authorLogin: author.login,
      authorColor: author.color,
      authorBold: author.bold,
      authorItalic: author.italic,
      text,
      image,
      refs,
      room,
    });
    // Відправник теж отримує розсилку: id і час — лише серверні.
    ports.publish(room, message);
    return { message };
  };
}
