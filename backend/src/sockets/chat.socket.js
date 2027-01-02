import { sendOnce } from "./idempotency.js";
import { onCommand, createQueue } from "./command.js";
import { AntiSpam } from "../services/antispam.js";
import { BaseException } from "../exceptions/base.exception.js";
import { MessageService } from "../services/message.service.js";
import { SOCKET_EVENTS } from "../constants/chat.constants.js";
import { STATUS_OPTIONS, COLOR_OPTIONS } from "../constants/auth.constants.js";
import { RoomPresence } from "./presence.js";
import { broadcastRoomUsers, broadcastRoomsState, broadcastSystemEvent } from "./broadcast.js";
import { assertClean } from "./toxicity.socket.js";
import { handleFilterCommand } from "./filterCommands.js";
import { AuthService } from "../services/auth.service.js";
import { QuizService } from "../services/quiz.service.js";
import { wasReplaced } from "./singleSession.js";
import { createJoinRoom } from "../modules/rooms/application/joinRoom.js";
import { RoomAccess } from "../modules/rooms/application/roomAccess.js";
import { ImageQuota } from "../services/imageQuota.service.js";
import { createSendRoomMessage } from "../modules/messaging/application/sendRoomMessage.js";
import logger from "../config/logger.js";

const joinRoom = createJoinRoom({
  access: RoomAccess,
  presence: RoomPresence,
  history: (room) => MessageService.getHistory({ room }),
});

/** Адаптер сокета для сценарію входу (modules/rooms/application/joinRoom.js). */
const toMember = (io, socket) => {
  const { userId, login, gender, color, status } = socket.data;
  return {
    socketId: socket.id,
    userId,
    profile: { id: userId, login, gender, color, status },
    enter: (room) => socket.join(room),
    leave: (room) => socket.leave(room),
    roomUsersChanged: (room) => broadcastRoomUsers(io, room, userId),
    roomsChanged: () => broadcastRoomsState(io),
  };
};

const sendRoomMessage = createSendRoomMessage({
  messages: MessageService,
  antiSpam: AntiSpam,
  imageQuota: ImageQuota,
});

export function registerChatSocket(io, socket) {
  // Вхід, зміна статусу й відключення одного сокета виконуються по черзі:
  // паралельні room:join інакше читали б ту саму "попередню кімнату".
  const serial = createQueue();

  // Кімната за замовчуванням НЕ призначається автоматично — клієнт явно
  // запитує room:join одразу після connect (див. useChatSocket на
  // фронтенді). Так presence-реєстр завжди відображає реальний намір
  // клієнта, а не серверне припущення про те, в якій кімнаті він "повинен" бути.
  onCommand(socket, SOCKET_EVENTS.ROOM_JOIN, async (payload, ack) => {
    const room = typeof payload === "string" ? payload : payload?.room;

    try {
      const { snapshot, systemEvents } = await joinRoom(toMember(io, socket), room);
      if (typeof ack === "function") {
        ack({ success: true, ...snapshot });
      }

      // Див. modules/rooms/application/joinRoom.js: розсилаємо ЛИШЕ після ack, щоб
      // клієнт встиг застосувати історію раніше, ніж отримає живе
      // "зайшов"/"перейшов" — інакше воно було б стерто
      // безумовним setMessages(result.messages) в обробнику ack.
      for (const { scopeRoom, payload: eventPayload } of systemEvents) {
        broadcastSystemEvent(io, scopeRoom, eventPayload);
      }
    } catch (err) {
      if (!(err instanceof BaseException)) throw err;
      logger.warn(
        `room:join не вдався для користувача ${socket.data.userId}: ${err.message}`,
      );
      if (typeof ack === "function") {
        ack({
          success: false,
          code: err.code ?? "ROOM_JOIN_FAILED",
          message: "Не вдалося приєднатися до кімнати",
        });
      }
    }
  }, { queue: serial });

  // Кімната — лише з серверного стану; клієнт передає тільки курсор.
  onCommand(socket, SOCKET_EVENTS.ROOM_HISTORY, async (payload, ack) => {
    const before = String(payload?.before ?? "");
    const room = await RoomPresence.getSocketRoom(socket.id);
    if (!room || !/^\d{1,18}$/.test(before)) {
      return ack?.({ success: false, code: "INVALID_PAYLOAD", message: "Некоректний запит" });
    }
    await RoomAccess.assertCanRead(socket.data.userId, room)
      .then(async () => ack?.({ success: true, room, ...(await MessageService.getOlder({ room, before })) }))
      .catch((err) => {
        if (!(err instanceof BaseException)) throw err;
        ack?.({ success: false, code: err.code, message: err.message });
      });
  });

  onCommand(socket, SOCKET_EVENTS.MESSAGE_SEND, async (payload, ack) => {
    const respond = (result) => {
      if (typeof ack === "function") {
        ack(result);
      } else if (!result.success) {
        socket.emit(SOCKET_EVENTS.MESSAGE_ERROR, result);
      }
    };

    const { userId, login, color, bold, italic } = socket.data;
    const object = typeof payload === "object" ? payload : null;

    try {
      let sent;
      const result = await sendOnce(userId, object?.clientMessageId, async () => {
        const { rejected, message } = await sendRoomMessage(
          {
            author: { id: userId, login, color, bold, italic },
            room: await RoomPresence.getSocketRoom(socket.id),
            text: typeof payload === "string" ? payload : payload?.text,
            // Бінарне вкладення (Buffer) — див. IMAGE_LIMITS і ImageProvider.
            image: object?.image,
            refs: object?.refs,
          },
          {
            handleCommand: (input) => handleFilterCommand(socket, input),
            moderate: (input) => assertClean(io, socket, input),
            publish: (room, dto) => io.to(room).emit(SOCKET_EVENTS.MESSAGE_NEW, dto),
          },
        );
        sent = message;
        return rejected ? { success: false, ...rejected } : { success: true };
      });
      respond(result);
      const message = sent;

      // Вікторина — після ack і без await: вона сама ловить усі помилки.
      if (message) {
        QuizService.handleMessage(io, { room: message.room, userId, login, text: message.text });
      }
    } catch (err) {
      if (!(err instanceof BaseException)) throw err;
      logger.warn(`message:send відхилено для користувача ${userId}: ${err.message}`);
      respond({ success: false, code: err.code ?? "MESSAGE_REJECTED", message: err.message });
    }
  }, { errorEvent: SOCKET_EVENTS.MESSAGE_ERROR });

  // status:update — зміна статусу доступності (таб "Налаштування")
  // без переходу в іншу кімнату. На відміну від кольору (PATCH
  // /api/auth/color, без живої розсилки), статус повинен одразу
  // з'явитися біля ніка у списку "Онлайн" в усіх, хто зараз бачить
  // цю кімнату — тому персистимо в БД (AuthService.updateStatus, той
  // самий шлях, що й REST PATCH /api/auth/status) І точково оновлюємо
  // presence-запис поточної кімнати цього сокета.
  onCommand(socket, SOCKET_EVENTS.STATUS_UPDATE, async (payload, ack) => {
    const status = typeof payload === "string" ? payload : payload?.status;
    const respond = (result) => {
      if (typeof ack === "function") ack(result);
    };

    if (!STATUS_OPTIONS.includes(status)) {
      return respond({
        success: false,
        code: "STATUS_INVALID",
        message: "Невірний статус",
      });
    }

    try {
      await AuthService.updateStatus({ userId: socket.data.userId, status });
      socket.data.status = status;

      const room = await RoomPresence.getSocketRoom(socket.id);
      if (room && (await RoomPresence.updateStatus(room, socket.id, status))) {
        await broadcastRoomUsers(io, room, socket.data.userId);
      }

      respond({ success: true, status });
    } catch (err) {
      if (!(err instanceof BaseException)) throw err;
      logger.warn(
        `status:update не вдався для користувача ${socket.data.userId}: ${err.message}`,
      );
      respond({
        success: false,
        code: "STATUS_UPDATE_FAILED",
        message: "Не вдалося оновити статус",
      });
    }
  }, { queue: serial });

  // color:update — зміна кольору тексту (панель "Зовнішній вигляд").
  // REST PATCH /api/auth/color лише пише в БД, а колір повідомлень
  // береться із socket.data.color (виставляється один раз при
  // підключенні, див. guards/socketAuth.guard.js) — тому без цього
  // обробника новий колір діяв би лише після перепідключення.
  onCommand(socket, SOCKET_EVENTS.COLOR_UPDATE, async (payload, ack) => {
    const color = typeof payload === "string" ? payload : payload?.color;
    const respond = (result) => {
      if (typeof ack === "function") ack(result);
    };

    if (!COLOR_OPTIONS.includes(color)) {
      return respond({
        success: false,
        code: "COLOR_INVALID",
        message: "Невірний колір",
      });
    }

    try {
      await AuthService.updateColor({ userId: socket.data.userId, color });
      socket.data.color = color;
      respond({ success: true, color });
    } catch (err) {
      if (!(err instanceof BaseException)) throw err;
      logger.warn(
        `color:update не вдався для користувача ${socket.data.userId}: ${err.message}`,
      );
      respond({
        success: false,
        code: "COLOR_UPDATE_FAILED",
        message: "Не вдалося оновити колір",
      });
    }
  });

  // textStyle:update — жирний/курсивний текст ("Зовнішній вигляд"),
  // той самий принцип, що й color:update: БД + socket.data.
  onCommand(socket, SOCKET_EVENTS.TEXT_STYLE_UPDATE, async (payload, ack) => {
    const respond = (result) => {
      if (typeof ack === "function") ack(result);
    };
    const isBoolOrUndef = (v) => v === undefined || typeof v === "boolean";
    const { bold, italic } = payload ?? {};

    if (
      !isBoolOrUndef(bold) ||
      !isBoolOrUndef(italic) ||
      (bold === undefined && italic === undefined)
    ) {
      return respond({
        success: false,
        code: "TEXT_STYLE_INVALID",
        message: "Невірні налаштування стилю тексту",
      });
    }

    try {
      const result = await AuthService.updateTextStyle({
        userId: socket.data.userId,
        bold,
        italic,
      });
      socket.data.bold = result.bold;
      socket.data.italic = result.italic;
      respond({ success: true, bold: result.bold, italic: result.italic });
    } catch (err) {
      if (!(err instanceof BaseException)) throw err;
      logger.warn(
        `textStyle:update не вдався для користувача ${socket.data.userId}: ${err.message}`,
      );
      respond({
        success: false,
        code: "TEXT_STYLE_UPDATE_FAILED",
        message: "Не вдалося оновити стиль тексту",
      });
    }
  });

  socket.on("disconnect", () => serial(async () => {
    try {
      const room = await RoomPresence.getSocketRoom(socket.id);
      if (!room) return;

      await RoomPresence.leave(room, socket.id);
      await broadcastRoomUsers(io, room, socket.data.userId);
      await broadcastRoomsState(io);

      // Сокет витіснено новою сесією того самого акаунта (див.
      // sockets/singleSession.js) — користувач нікуди не пішов, тож
      // "Вийшов з кімнати" не показуємо. Прапорець у Redis, бо витіснення може
      // прийти з іншого інстансу.
      if (await wasReplaced(socket.id)) return;

      // "Вийшов з кімнати" — бачать ті, хто залишився в кімнаті.
      broadcastSystemEvent(io, room, {
        event: "leave",
        login: socket.data.login,
        gender: socket.data.gender,
        color: socket.data.color,
        room,
      });
    } catch (err) {
      logger.warn(`disconnect-обробка не вдалася для сокета ${socket.id}: ${err.message}`);
    }
  }));
}
