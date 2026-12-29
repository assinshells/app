import { safeOn } from "./safeOn.js";
import { AntiSpam } from "../services/antispam.js";
import { BaseException } from "../exceptions/base.exception.js";
import { MessageService } from "../services/message.service.js";
import { DEFAULT_ROOM, SOCKET_EVENTS, isValidRoom } from "../constants/chat.constants.js";
import { STATUS_OPTIONS, COLOR_OPTIONS } from "../constants/auth.constants.js";
import { RoomPresence } from "./presence.js";
import { broadcastRoomUsers, broadcastRoomsState } from "./broadcast.js";
import { AuthService } from "../services/auth.service.js";
import { QuizService } from "../services/quiz.service.js";
import { wasReplaced } from "./singleSession.js";
import { getLocks } from "./moderation.socket.js";
import { PRISON_ROOM, lockFor } from "../services/moderation.rules.js";
import logger from "../config/logger.js";

/**
 * broadcastSystemEvent — розсилає системне повідомлення (вхід/перехід/
 * вихід) учасникам КОНКРЕТНОЇ Socket.IO room через io.to(scopeRoom) —
 * не глобально. scopeRoom — це КОМУ видно ефект (хто повинен побачити
 * рядок у своїй стрічці), а payload.room — це НАЗВА кімнати, згадана в
 * тексті повідомлення; для події 'switch' вони РІЗНІ: розсилається в
 * СТАРУ кімнату (scopeRoom), а текст називає НОВУ (payload.room), див.
 * joinRoom нижче. gender потрібен фронтенду, щоб обрати форму дієслова
 * (див. shared/lib/systemMessage.js).
 */
function broadcastSystemEvent(io, scopeRoom, { event, login, gender, color, room }) {
  io.to(scopeRoom).emit(SOCKET_EVENTS.SYSTEM_EVENT, {
    id: `sys-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
    type: "system",
    event,
    login,
    gender,
    color,
    room,
    timestamp: Date.now(),
  });
}

/**
 * joinRoom — переводить socket з поточної кімнати (якщо є) у цільову:
 * оновлює і Socket.IO room (потрібна для розсилки message:new лише
 * учасникам кімнати), і presence-реєстр (потрібен для підрахунку "хто
 * онлайн"), потім повертає знімок (історія повідомлень + учасники) —
 * це єдина відповідь на room:join, другий окремий запит історії не потрібен.
 *
 * Системні події (вхід/перехід) НЕ розсилаються звідси напряму —
 * функція лише ЗБИРАЄ їх у systemEvents і повертає викликаючому
 * коду (див. SOCKET_EVENTS.ROOM_JOIN нижче), щоб той розіслав їх уже
 * ПІСЛЯ відправлення ack з історією. Це важливо: якщо розіслати їх
 * раніше за ack, клієнт отримає live-подію "зайшов" раніше,
 * ніж ack зі знімком історії, а обробник ack безумовно робить
 * setMessages(result.messages) — це стерло б уже відмальоване
 * системне повідомлення (гонка станів, через яку воно "блимало" і
 * зникало).
 */
async function joinRoom(io, socket, requestedRoom) {
  const wantedRoom = isValidRoom(requestedRoom) ? requestedRoom : DEFAULT_ROOM;
  // Єдина точка входу в кімнати — тут і перевіряються бани.
  const locks = await getLocks(socket.data.userId);
  const blocked = lockFor(locks, wantedRoom);
  const targetRoom = blocked ? PRISON_ROOM : wantedRoom;

  const previousRoom = await RoomPresence.getSocketRoom(socket.id);
  const systemEvents = [];

  if (previousRoom !== targetRoom) {
    if (previousRoom) {
      socket.leave(previousRoom);
      await RoomPresence.leave(previousRoom, socket.id);
      // Сам сокет, що йде, уже не перебуває в Socket.IO room previousRoom
      // (socket.leave вище), тому цей emit до нього не долетить — якщо
      // він був останнім у кімнаті, отримувачів у події взагалі 0, і
      // це нормально: актуальний (у т.ч. нульовий) лічильник тому, хто
      // йде, доставить broadcastRoomsState(io) нижче — той завжди явно
      // включає count: 0 для спорожнілої кімнати (див. presence.js).
      await broadcastRoomUsers(io, previousRoom);

      // "Перейшов у кімнату X" — бачать ЛИШЕ ті, хто залишився в
      // СТАРІЙ кімнаті (scopeRoom = previousRoom); сам той, хто переходить,
      // цього вже не побачить (він вийшов з previousRoom рядком вище) —
      // і це правильно, йому за мить прийде своє "зайшов" в нову.
      systemEvents.push({
        scopeRoom: previousRoom,
        payload: {
          event: "switch",
          login: socket.data.login,
          gender: socket.data.gender,
          color: socket.data.color,
          room: targetRoom,
        },
      });
    }

    socket.join(targetRoom);
    await RoomPresence.join(targetRoom, socket.id, {
      id: socket.data.userId,
      login: socket.data.login,
      gender: socket.data.gender,
      color: socket.data.color,
      status: socket.data.status,
    });
    await broadcastRoomUsers(io, targetRoom);
    await broadcastRoomsState(io);

    // "Зайшов у кімнату" — бачать УСІ, хто зараз у цільовій
    // кімнаті (включно з самим тим, хто увійшов, він вже participant
    // targetRoom після socket.join вище), незалежно від того, перший
    // це вхід за сесію чи перехід з іншої кімнати — повідомлення однакове.
    systemEvents.push({
      scopeRoom: targetRoom,
      payload: {
        event: "join",
        login: socket.data.login,
        gender: socket.data.gender,
        color: socket.data.color,
        room: targetRoom,
      },
    });
  }

  const [messages, users] = await Promise.all([
    MessageService.getHistory({ room: targetRoom }),
    RoomPresence.listUsers(targetRoom),
  ]);

  return {
    snapshot: {
      room: targetRoom,
      locks,
      blocked,
      messages,
      users,
      count: users.length,
    },
    systemEvents,
  };
}

export function registerChatSocket(io, socket) {
  // Кімната за замовчуванням НЕ призначається автоматично — клієнт явно
  // запитує room:join одразу після connect (див. useChatSocket на
  // фронтенді). Так presence-реєстр завжди відображає реальний намір
  // клієнта, а не серверне припущення про те, в якій кімнаті він "повинен" бути.
  safeOn(socket, SOCKET_EVENTS.ROOM_JOIN, async (payload, ack) => {
    const room = typeof payload === "string" ? payload : payload?.room;

    try {
      const { snapshot, systemEvents } = await joinRoom(io, socket, room);
      if (typeof ack === "function") {
        ack({ success: true, ...snapshot });
      }

      // Див. коментар у joinRoom: розсилаємо ЛИШЕ після ack, щоб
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
  });

  safeOn(socket, SOCKET_EVENTS.MESSAGE_SEND, async (payload, ack) => {
    const respond = (result) => {
      if (typeof ack === "function") {
        ack(result);
      } else if (!result.success) {
        socket.emit(SOCKET_EVENTS.MESSAGE_ERROR, result);
      }
    };

    const room = await RoomPresence.getSocketRoom(socket.id);
    const text = typeof payload === "string" ? payload : payload?.text;
    // Бінарне вкладення (Buffer) — див. IMAGE_LIMITS і ImageProvider.
    const image = typeof payload === "object" ? payload?.image : undefined;

    // room береться лише з серверного стану сокета, не з payload.
    if (!room) {
      return respond({
        success: false,
        code: "ROOM_REQUIRED",
        message: "Спочатку потрібно приєднатися до кімнати",
      });
    }

    try {
      await AntiSpam.assertAllowed({ userId: socket.data.userId, scope: room, text });

      const message = await MessageService.sendMessage({
        authorId: socket.data.userId,
        authorLogin: socket.data.login,
        authorColor: socket.data.color,
        authorBold: socket.data.bold,
        authorItalic: socket.data.italic,
        text,
        image,
        refs: payload?.refs,
        room,
      });

      // Розсилаємо в room, включно з самим відправником — єдине джерело
      // істини (серверний id/timestamp), без окремого оптимістичного
      // рендеру на клієнті, який потім довелося б звіряти/дедуплікувати.
      io.to(room).emit(SOCKET_EVENTS.MESSAGE_NEW, message);

      respond({ success: true });

      // Вікторина (команди !викторина/!очки/!топ та перевірка відповіді).
      // Після respond і БЕЗ await: ack відправнику не залежить від бота,
      // а QuizService.handleMessage сам ловить усі помилки.
      QuizService.handleMessage(io, {
        room,
        userId: socket.data.userId,
        login: socket.data.login,
        text: message.text,
      });
    } catch (err) {
      if (!(err instanceof BaseException)) throw err;
      logger.warn(
        `message:send відхилено для користувача ${socket.data.userId}: ${err.message}`,
      );
      respond({
        success: false,
        code: err.code ?? "MESSAGE_REJECTED",
        message: err.message,
      });
    }
  });

  // status:update — зміна статусу доступності (таб "Налаштування")
  // без переходу в іншу кімнату. На відміну від кольору (PATCH
  // /api/auth/color, без живої розсилки), статус повинен одразу
  // з'явитися біля ніка у списку "Онлайн" в усіх, хто зараз бачить
  // цю кімнату — тому персистимо в БД (AuthService.updateStatus, той
  // самий шлях, що й REST PATCH /api/auth/status) І точково оновлюємо
  // presence-запис поточної кімнати цього сокета.
  safeOn(socket, SOCKET_EVENTS.STATUS_UPDATE, async (payload, ack) => {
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
        await broadcastRoomUsers(io, room);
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
  });

  // color:update — зміна кольору тексту (панель "Зовнішній вигляд").
  // REST PATCH /api/auth/color лише пише в БД, а колір повідомлень
  // береться із socket.data.color (виставляється один раз при
  // підключенні, див. guards/socketAuth.guard.js) — тому без цього
  // обробника новий колір діяв би лише після перепідключення.
  safeOn(socket, SOCKET_EVENTS.COLOR_UPDATE, async (payload, ack) => {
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
  safeOn(socket, SOCKET_EVENTS.TEXT_STYLE_UPDATE, async (payload, ack) => {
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

  socket.on("disconnect", async () => {
    try {
      const room = await RoomPresence.getSocketRoom(socket.id);
      if (!room) return;

      await RoomPresence.leave(room, socket.id);
      await broadcastRoomUsers(io, room);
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
  });
}
