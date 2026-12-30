/** Особисте повідомлення: вміст -> антиспам -> одержувач і блокування -> публікація. */
export function createSendDirectMessage({ messages, antiSpam, imageQuota }) {
  return async function sendDirectMessage({ sender, recipientLogin, text, image }, { publish }) {
    const input = { senderId: sender.id, senderLogin: sender.login, recipientLogin, text, image };
    const content = messages.validate(input);
    await antiSpam.assertAllowed({ userId: sender.id, scope: `dm:${recipientLogin}`, text });

    const release = content.image
      ? await imageQuota.reserve(sender.id, content.image.size)
      : null;
    let sent;
    try {
      sent = await messages.sendPrivateMessage(input);
    } catch (err) {
      await release?.();
      throw err;
    }
    const { message, recipientId } = sent;
    publish(recipientId, message);
    return { message };
  };
}
