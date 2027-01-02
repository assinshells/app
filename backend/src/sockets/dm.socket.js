import { sendOnce } from "./idempotency.js";
import { onCommand } from "./command.js";
import { AntiSpam } from "../services/antispam.js";
import { BaseException } from "../exceptions/base.exception.js";
import { PrivateMessageService } from "../services/privateMessage.service.js";
import { SOCKET_EVENTS, dmChannel } from "../constants/chat.constants.js";
import { BlockService } from "../services/block.service.js";
import { FriendService } from "../services/friend.service.js";
import logger from "../config/logger.js";
import { ImageQuota } from "../services/imageQuota.service.js";
import { createSendDirectMessage } from "../modules/messaging/application/sendDirectMessage.js";

const sendDirectMessage = createSendDirectMessage({
  messages: PrivateMessageService,
  antiSpam: AntiSpam,
  imageQuota: ImageQuota,
});

export function registerDmSocket(io, socket) {
  // Персональний канал користувача. На відміну від currentRoom (див.
  // chat.socket.js), сокет вступає сюди один раз при конекті і НЕ
  // покидає його ніколи за життя з'єднання — особисті повідомлення мають
  // долітати незалежно від того, в якій публічній кімнаті чату
  // користувач перебуває прямо зараз (або не перебуває в жодній).
  socket.join(dmChannel(socket.data.userId));

  // dm:open — історія листування з конкретним співрозмовником (за
  // логіном), запитується при відкритті вкладки в DirectMessagesModal.
  // Аналог room:join для DM, тільки без побічних ефектів на presence —
  // відкрити діалог не означає "увійти" кудись, це просто читання історії.
  onCommand(socket, SOCKET_EVENTS.DM_HISTORY, async (payload, ack) => {
    const before = String(payload?.before ?? "");
    const otherLogin = payload?.login;
    if (typeof otherLogin !== "string" || !/^\d{1,18}$/.test(before)) {
      return ack?.({ success: false, code: "INVALID_PAYLOAD", message: "Некоректний запит" });
    }
    const page = await PrivateMessageService.getOlder({ userId: socket.data.userId, otherLogin, before });
    ack?.({ success: true, ...page });
  });

  onCommand(socket, SOCKET_EVENTS.DM_OPEN, async (payload, ack) => {
    const login = typeof payload === "string" ? payload : payload?.login;

    try {
      const { messages, blocked } = await PrivateMessageService.getConversation({
        userId: socket.data.userId,
        otherLogin: login,
      });
      if (typeof ack === "function") {
        // blocked — заблокована відправка в цьому діалозі (в один із
        // двох боків, див. коментар у getConversation) — фронт вирішує,
        // чи вимкнути форму, чи взагалі не відкривати вікно (див.
        // useDmStore.openConversation/_loadHistory).
        ack({ success: true, login, messages, blocked });
      }
    } catch (err) {
      if (!(err instanceof BaseException)) throw err;
      logger.warn(`dm:open не вдався для користувача ${socket.data.userId}: ${err.message}`);
      if (typeof ack === "function") {
        ack({ success: false, message: "Не вдалося відкрити діалог" });
      }
    }
  });

  // dm:list — зведення по всіх діалогах (вертикальні вкладки в модалці).
  onCommand(socket, SOCKET_EVENTS.DM_LIST, async (_payload, ack) => {
    try {
      const conversations = await PrivateMessageService.listConversations({
        userId: socket.data.userId,
      });
      if (typeof ack === "function") {
        ack({ success: true, conversations });
      }
    } catch (err) {
      if (!(err instanceof BaseException)) throw err;
      logger.warn(`dm:list не вдався для користувача ${socket.data.userId}: ${err.message}`);
      if (typeof ack === "function") {
        ack({ success: false, message: "Не вдалося завантажити діалоги" });
      }
    }
  });

  // dm:delete — видалити чат (block: ще й стерти в обох і заблокувати).
  onCommand(socket, SOCKET_EVENTS.DM_DELETE, async (payload, ack) => {
    const me = socket.data.userId;
    const block = payload?.block === true;
    try {
      const { otherId, otherLogin } = await PrivateMessageService.deleteConversation({
        userId: me, userLogin: socket.data.login, otherLogin: String(payload?.login ?? ""), block,
      });
      const mine = io.to(dmChannel(me));
      mine.emit(SOCKET_EVENTS.DM_CLEARED, { login: otherLogin, removed: true });
      if (block) {
        mine.emit(SOCKET_EVENTS.BLOCK_UPDATED, { blocked: await BlockService.listBlocked({ blockerId: me }) });
        mine.emit(SOCKET_EVENTS.FRIEND_UPDATED, { friends: await FriendService.listFriends({ ownerId: me }) });
        const theirs = io.to(dmChannel(otherId));
        theirs.emit(SOCKET_EVENTS.DM_BLOCKED_CHANGED, { by: socket.data.login, blocked: true });
        theirs.emit(SOCKET_EVENTS.FRIEND_UPDATED, { friends: await FriendService.listFriends({ ownerId: otherId }) });
      }
      ack?.({ success: true });
    } catch (err) {
      if (!(err instanceof BaseException)) throw err;
      ack?.({ success: false, message: err.message });
    }
  });

  // dm:read — явне позначення діалогу прочитаним без перезапиту історії
  // (див. коментар у privateMessage.service.js). Викликається клієнтом
  // без ack (fire-and-forget) — це фонова синхронізація стану, UI на
  // відповідь сервера не чекає.
  onCommand(socket, SOCKET_EVENTS.DM_READ, async (payload) => {
    const login = typeof payload === "string" ? payload : payload?.login;
    if (!login) return;

    try {
      await PrivateMessageService.markConversationAsRead({
        userId: socket.data.userId,
        otherLogin: login,
      });
    } catch (err) {
      if (!(err instanceof BaseException)) throw err;
      logger.warn(`dm:read не вдався для користувача ${socket.data.userId}: ${err.message}`);
    }
  });

  onCommand(socket, SOCKET_EVENTS.DM_SEND, async (payload, ack) => {
    const respond = (result) => {
      if (typeof ack === "function") {
        ack(result);
      } else if (!result.success) {
        socket.emit(SOCKET_EVENTS.DM_ERROR, result);
      }
    };

    const recipientLogin = typeof payload === "object" ? payload?.to : undefined;
    const text = typeof payload === "object" ? payload?.text : undefined;
    const image = typeof payload === "object" ? payload?.image : undefined;

    try {
      const senderId = socket.data.userId;
      const result = await sendOnce(senderId, payload?.clientMessageId, async () => {
        await sendDirectMessage(
          { sender: { id: senderId, login: socket.data.login }, recipientLogin, text, image },
          {
            // Одержувачу і всім вкладкам самого відправника.
            publish: (recipientId, message) =>
              io.to(dmChannel(recipientId)).to(dmChannel(senderId)).emit(SOCKET_EVENTS.DM_NEW, message),
          },
        );
        return { success: true };
      });

      respond(result);
    } catch (err) {
      if (!(err instanceof BaseException)) throw err;
      logger.warn(
        `dm:send відхилено для користувача ${socket.data.userId}: ${err.message}`,
      );
      respond({
        success: false,
        code: err.code ?? "PRIVATE_MESSAGE_REJECTED",
        message: err.message,
      });
    }
  }, { errorEvent: SOCKET_EVENTS.DM_ERROR });
}
