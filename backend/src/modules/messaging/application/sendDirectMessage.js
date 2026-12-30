/** Особисте повідомлення: вміст -> антиспам -> одержувач і блокування -> публікація. */
export function createSendDirectMessage({ messages, antiSpam }) {
  return async function sendDirectMessage({ sender, recipientLogin, text, image }, { publish }) {
    const input = { senderId: sender.id, senderLogin: sender.login, recipientLogin, text, image };
    messages.validate(input);
    await antiSpam.assertAllowed({ userId: sender.id, scope: `dm:${recipientLogin}`, text });

    const { message, recipientId } = await messages.sendPrivateMessage(input);
    publish(recipientId, message);
    return { message };
  };
}
