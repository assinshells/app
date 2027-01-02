import { ImageProcessor } from "../../../providers/imageProcessor.js";
/** Особисте повідомлення: вміст -> антиспам -> одержувач і блокування -> публікація. */
export function createSendDirectMessage({ messages, antiSpam, imageQuota, images = ImageProcessor }) {
  return async function sendDirectMessage({ sender, recipientLogin, text, image }, { publish }) {
    const input = { senderId: sender.id, senderLogin: sender.login, recipientLogin, text, image };
    const content = messages.validate(input);
    await antiSpam.assertAllowed({ userId: sender.id, scope: `dm:${recipientLogin}`, text });

    // Після антиспаму: перекодування дороге. У сховище йде лише результат.
    const picture = content.image ? await images.sanitize(content.image) : null;
    const release = picture
      ? await imageQuota.reserve(sender.id, picture.size)
      : null;
    let sent;
    try {
      sent = await messages.sendPrivateMessage({ ...input, image: picture?.data });
    } catch (err) {
      await release?.();
      throw err;
    }
    const { message, recipientId } = sent;
    publish(recipientId, message);
    return { message };
  };
}
