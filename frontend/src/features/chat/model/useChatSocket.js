import { useCallback, useEffect, useRef, useState } from "react";
import { chatSocket } from "@shared/api/socket.js";
import { emitSend } from "@shared/api/emitSend.js";
import { applyUserDelta, mergeHistory, trimFeed } from "@shared/lib/messageSync.js";
import { DEFAULT_ROOM } from "@features/chat/constants/rooms.constants.js";
import { useModerationStore } from "@features/moderation/model/useModerationStore.js";
import { useCurrentUserStore } from "@shared/lib/currentUserStore.js";
import { Storage } from "@shared/lib/storage.js";

const MESSAGE_NEW = "message:new";
const MESSAGE_SEND = "message:send";
const ROOM_KEY = "userRoom";
const ROOM_JOIN = "room:join";
const ROOM_HISTORY = "room:history";
const HISTORY_PAGE = 50; // як CHAT_LIMITS.HISTORY_DEFAULT_LIMIT на сервері
const ROOM_USERS = "room:users";
const ROOM_USERS_DELTA = "room:users:delta";
const ROOMS_STATE = "rooms:state";
const SYSTEM_EVENT = "system:event";
const SESSION_REPLACED = "session:replaced";
const STATUS_UPDATE = "status:update";
const COLOR_UPDATE = "color:update";
const TEXT_STYLE_UPDATE = "textStyle:update";

/**
 * useChatSocket — тримає живе Socket.IO-з'єднання і поточну активну
 * кімнату. Історія повідомлень і список онлайн-користувачів кімнати
 * приходять не через окремий REST-запит, а прямо в ack на room:join —
 * сервер все одно повинен обробити join через сокет (щоб порахувати
 * presence), тож віддавати знімок у тому самому round-trip дешевше, ніж
 * дублювати його окремим HTTP-запитом.
 *
 * roomCounts — лічильники учасників по УСІХ кімнатах (оновлюються
 * наживо через rooms:state), потрібні для списку кімнат у сайдбарі,
 * навіть для тих, в яких користувач зараз не перебуває.
 * roomUsers — учасники ЛИШЕ активної кімнати (зі статтю), потрібні для
 * вкладки "Користувачі" в сайдбарі.
 *
 * Системні повідомлення (event: 'join'|'switch'|'leave') приходять як
 * окрема подія (system:event, див. backend) і підмішуються в той самий
 * масив messages, що й звичайні повідомлення чату — ChatConversation
 * розрізняє їх за полем message.type === 'system'.
 */
export function useChatSocket({ enabled, initialRoom }) {
  const startRoom = initialRoom || DEFAULT_ROOM;
  const [activeRoom, setActiveRoom] = useState(startRoom);
  const activeRoomRef = useRef(startRoom);
  // Кімната, чия історія вже на екрані (null — ще завантажується).
  const loadedRoomRef = useRef(null);
  // Зміни складу, що прийшли, поки чекаємо знімок від room:join.
  const pendingDeltasRef = useRef([]);

  const [messages, setMessages] = useState([]);
  const [connected, setConnected] = useState(chatSocket.connected);
  const [historyLoaded, setHistoryLoaded] = useState(false);
  const [olderExhausted, setOlderExhausted] = useState(true);
  const [loadingOlder, setLoadingOlder] = useState(false);
  const loadingOlderRef = useRef(false);
  const [roomCounts, setRoomCounts] = useState({});
  const [roomUsers, setRoomUsers] = useState([]);

  // sessionReplaced — цей акаунт відкрито в іншому браузері/вкладці,
  // сервер витіснив це з'єднання (одна активна сесія на акаунт).
  const [sessionReplaced, setSessionReplaced] = useState(false);

  // joinError — явна відмова сервера на конкретний room:join.
  const [joinError, setJoinError] = useState(null);

  useEffect(() => {
    activeRoomRef.current = activeRoom;
  }, [activeRoom]);

  useEffect(() => {
    Storage.set(ROOM_KEY, activeRoom);
  }, [activeRoom]);

  // Єдина точка обробки результату room:join (при connect і switchRoom).
  const applyJoinOutcome = useCallback((result) => {
    if (result?.success) {
      // Сервер міг перенаправити в «Бєспрєдєл».
      activeRoomRef.current = result.room;
      setActiveRoom(result.room);
      useModerationStore.getState().setLocks(result.locks);
      if (result.blocked) useModerationStore.getState().showBlocked(result.blocked);
      const keepSystem = loadedRoomRef.current === result.room;
      loadedRoomRef.current = result.room;
      setMessages((prev) =>
        mergeHistory(prev, result.messages ?? [], { room: result.room, keepSystem }),
      );
      setOlderExhausted((result.messages?.length ?? 0) < HISTORY_PAGE);
      setRoomUsers(pendingDeltasRef.current
        .filter((delta) => delta.room === result.room)
        .reduce(applyUserDelta, result.users ?? []));
      setRoomCounts((prev) => ({ ...prev, [result.room]: result.count }));
      setJoinError(null);
    } else {
      setJoinError({ code: result?.code, message: result?.message });
    }
    setHistoryLoaded(true);
  }, []);

  useEffect(() => {
    if (!enabled) return undefined;

    const handleConnect = () => {
      setConnected(true);
      setSessionReplaced(false);

      // presence на сервері прив'язаний до socket.id, тому після
      // (пере)підключення потрібен новий join.
      const room = activeRoomRef.current;
      pendingDeltasRef.current = [];
      chatSocket.emit(ROOM_JOIN, { room }, (result) => {
        // Поки чекали, користувач міг перейти в іншу кімнату.
        if (room === activeRoomRef.current) applyJoinOutcome(result);
      });
    };

    const handleDisconnect = () => setConnected(false);

    // Сервер розриває це з'єднання — клієнт НЕ перепідключається сам
    // (io server disconnect), тож показуємо екран з кнопкою "Використати тут".
    const handleMessageDeleted = ({ id }) =>
      setMessages((prev) =>
        prev.map((m) => (m.id === id ? { ...m, deleted: true, text: "", image: null, refs: [] } : m)),
      );

    const handleSessionReplaced = () => {
      setSessionReplaced(true);
      setConnected(false);
    };

    const handleMessageNew = (message) => {
      // Після перемикання ще може долетіти репліка з попередньої кімнати.
      if (message.room && message.room !== activeRoomRef.current) return;
      setMessages((prev) => {
        if (prev.some((m) => m.id === message.id)) return prev;
        return appendLive(prev, message);
      });
    };

    const appendLive = (prev, message) => {
      const next = trimFeed([...prev, message]);
      // Обрізали старе — його знову можна догрузити.
      if (next.length <= prev.length) setOlderExhausted(false);
      return next;
    };

    const handleSystemEvent = (message) => {
      setMessages((prev) => {
        if (prev.some((m) => m.id === message.id)) return prev;
        return appendLive(prev, message);
      });
    };

    const handleRoomUsersDelta = (payload) => {
      setRoomCounts((prev) => ({ ...prev, [payload.room]: payload.count }));
      if (payload.room !== activeRoomRef.current) return;
      pendingDeltasRef.current.push(payload);
      if (pendingDeltasRef.current.length > 100) pendingDeltasRef.current.shift();
      setRoomUsers((prev) => applyUserDelta(prev, payload));
    };

    const handleRoomUsers = (payload) => {
      setRoomCounts((prev) => ({ ...prev, [payload.room]: payload.count }));
      if (payload.room === activeRoomRef.current) {
        setRoomUsers(payload.users ?? []);
      }
    };

    const handleRoomsState = (counts) => {
      setRoomCounts((prev) => ({ ...prev, ...counts }));
    };

    const handleLocks = ({ locks, banned }) => {
      useModerationStore.getState().setLocks(locks);
      if (!banned) return;
      useModerationStore
        .getState()
        .showBlocked({ ...banned, until: locks.confinedUntil });
      // Повторний вхід: сервер уже прибрав сокет із закритої кімнати.
      activeRoomRef.current = "bespredel";
      setActiveRoom("bespredel");
      loadedRoomRef.current = null;
      setMessages([]);
      pendingDeltasRef.current = [];
      chatSocket.emit(ROOM_JOIN, { room: "bespredel" }, applyJoinOutcome);
    };
    const handleRole = ({ role }) => useCurrentUserStore.setState({ role });
    chatSocket.on("mod:locks", handleLocks);
    chatSocket.on("mod:role", handleRole);

    chatSocket.on("connect", handleConnect);
    chatSocket.on("disconnect", handleDisconnect);
    chatSocket.on(SESSION_REPLACED, handleSessionReplaced);
    chatSocket.on(MESSAGE_NEW, handleMessageNew);
    chatSocket.on("message:deleted", handleMessageDeleted);
    chatSocket.on(SYSTEM_EVENT, handleSystemEvent);
    chatSocket.on(ROOM_USERS, handleRoomUsers);
    chatSocket.on(ROOM_USERS_DELTA, handleRoomUsersDelta);
    chatSocket.on(ROOMS_STATE, handleRoomsState);

    chatSocket.connect();

    return () => {
      chatSocket.off("mod:locks", handleLocks);
      chatSocket.off("mod:role", handleRole);
      chatSocket.off("connect", handleConnect);
      chatSocket.off("disconnect", handleDisconnect);
      chatSocket.off(SESSION_REPLACED, handleSessionReplaced);
      chatSocket.off(MESSAGE_NEW, handleMessageNew);
      chatSocket.off("message:deleted", handleMessageDeleted);
      chatSocket.off(SYSTEM_EVENT, handleSystemEvent);
      chatSocket.off(ROOM_USERS, handleRoomUsers);
      chatSocket.off(ROOM_USERS_DELTA, handleRoomUsersDelta);
      chatSocket.off(ROOMS_STATE, handleRoomsState);
      chatSocket.disconnect();
    };
  }, [enabled, applyJoinOutcome]);

  const switchRoom = useCallback(
    (room) => {
      if (!room || room === activeRoomRef.current) return;

      activeRoomRef.current = room;
      setActiveRoom(room);
      loadedRoomRef.current = null;
      setMessages([]);
      setRoomUsers([]);
      setHistoryLoaded(false);
      setJoinError(null);

      if (!chatSocket.connected) return;

      pendingDeltasRef.current = [];
      chatSocket.emit(ROOM_JOIN, { room }, (result) => {
        // Користувач міг встигнути перемкнутися на іншу кімнату, поки
        // йшов цей запит — застосовуємо відповідь лише якщо вона все
        // ще стосується кімнати, яка активна прямо зараз.
        // Відповідь на застарілий запит (не на поточну кімнату) ігноруємо.
        if (room !== activeRoomRef.current) {
          setHistoryLoaded(true);
          return;
        }
        applyJoinOutcome(result);
      });
    },
    [applyJoinOutcome],
  );

  const oldestId = messages.find((m) => m.type !== "system")?.id ?? null;

  const loadOlder = useCallback(() => {
    if (!oldestId || loadingOlderRef.current || !chatSocket.connected) return;

    const room = activeRoomRef.current;
    loadingOlderRef.current = true;
    setLoadingOlder(true);
    chatSocket.timeout(10_000).emit(ROOM_HISTORY, { before: oldestId }, (err, result) => {
      loadingOlderRef.current = false;
      setLoadingOlder(false);
      // Поки чекали, користувач міг перейти в іншу кімнату.
      if (err || !result?.success || result.room !== room || room !== activeRoomRef.current) return;

      setMessages((prev) => {
        if (!prev.some((m) => m.id === oldestId)) return prev; // історію замінено
        const known = new Set(prev.map((m) => m.id));
        return [...result.messages.filter((m) => !known.has(m.id)), ...prev];
      });
      setOlderExhausted(!result.hasMore);
    });
  }, [oldestId]);

  // Свідоме повернення в цю вкладку: нове підключення витісне іншу сесію.
  const reclaimSession = useCallback(() => {
    setSessionReplaced(false);
    chatSocket.connect();
  }, []);

  /**
   * sendMessage — text і/або image (Blob, уже стиснутий — див.
   * shared/lib/image.js). Картинка їде бінарним вкладенням тієї ж події
   * message:send.
   */
  const sendMessage = useCallback(async (text, image, refs = []) => {
    const result = await emitSend(MESSAGE_SEND, {
      target: activeRoomRef.current,
      payload: { text, refs, room: activeRoomRef.current },
      image,
    });
    if (result?.success) return;

    const err = new Error(result?.message || "Не вдалося надіслати повідомлення");
    err.code = result?.code;
    throw err;
  }, []);

  /**
   * updateStatus — емітить status:update (див. sockets/chat.socket.js):
   * сервер персистить статус у БД і, якщо сокет зараз перебуває в
   * якійсь кімнаті, точково оновлює presence-запис і розсилає
   * room:users — тому власний внесок у roomUsers (рядок "себе" у
   * списку "Онлайн") прийде тим самим шляхом, що й для інших
   * учасників, окремо його оновлювати тут не потрібно.
   */
  const updateStatus = useCallback((status) => {
    return new Promise((resolve, reject) => {
      if (!chatSocket.connected) {
        reject(new Error("Немає з'єднання з сервером"));
        return;
      }

      chatSocket.emit(STATUS_UPDATE, { status }, (result) => {
        if (result?.success) {
          resolve(result.status);
          return;
        }

        reject(new Error(result?.message || "Не вдалося оновити статус"));
      });
    });
  }, []);

  /**
   * updateColor — емітить color:update: сервер персистить колір у БД і
   * оновлює socket.data.color, тож наступні повідомлення йдуть уже
   * новим кольором (без перепідключення).
   */
  const updateColor = useCallback((color) => {
    return new Promise((resolve, reject) => {
      if (!chatSocket.connected) {
        reject(new Error("Немає з'єднання з сервером"));
        return;
      }

      chatSocket.emit(COLOR_UPDATE, { color }, (result) => {
        if (result?.success) {
          resolve(result.color);
          return;
        }

        reject(new Error(result?.message || "Не вдалося оновити колір"));
      });
    });
  }, []);

  /**
   * updateTextStyle — емітить textStyle:update ({ bold?, italic? }),
   * аналогічно updateColor.
   */
  const updateTextStyle = useCallback((style) => {
    return new Promise((resolve, reject) => {
      if (!chatSocket.connected) {
        reject(new Error("Немає з'єднання з сервером"));
        return;
      }

      chatSocket.emit(TEXT_STYLE_UPDATE, style, (result) => {
        if (result?.success) {
          resolve(result);
          return;
        }

        reject(new Error(result?.message || "Не вдалося оновити стиль тексту"));
      });
    });
  }, []);

  return {
    activeRoom,
    switchRoom,
    messages,
    hasOlder: !olderExhausted && oldestId !== null,
    loadingOlder,
    loadOlder,
    connected,
    historyLoaded,
    roomCounts,
    roomUsers,
    sendMessage,
    updateStatus,
    updateColor,
    updateTextStyle,
    sessionReplaced,
    reclaimSession,
    joinError,
    dismissJoinError: useCallback(() => setJoinError(null), []),
  };
}
