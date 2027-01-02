import { chatSocket } from "@shared/api/socket.js";
import { createOutbox } from "@shared/lib/messageSync.js";

const TEXT_TIMEOUT_MS = 10_000;
const IMAGE_TIMEOUT_MS = 30_000;
const outbox = createOutbox();
const imageKeys = new WeakMap();
let imageSeq = 0;

const imageKey = (image) => {
  if (!image) return "";
  if (!imageKeys.has(image)) imageKeys.set(image, ++imageSeq);
  return imageKeys.get(image);
};

/** Відправка з тайм-аутом і захистом від дублів. Завжди повертає відповідь. */
export async function emitSend(event, { target, payload, image }) {
  const signature = JSON.stringify([event, target, payload, imageKey(image)]);
  const body = { ...payload, clientMessageId: outbox.idFor(signature) };
  if (image) body.image = await image.arrayBuffer();

  if (!chatSocket.connected) return { success: false, message: "Немає з'єднання з сервером" };

  try {
    const result = await chatSocket
      .timeout(image ? IMAGE_TIMEOUT_MS : TEXT_TIMEOUT_MS)
      .emitWithAck(event, body);
    if (result?.code !== "SEND_IN_PROGRESS") outbox.settle(signature);
    return result;
  } catch {
    return {
      success: false,
      code: "SEND_TIMEOUT",
      message: "Сервер не відповів. Натисніть «Надіслати» ще раз — дубля не буде",
    };
  }
}
