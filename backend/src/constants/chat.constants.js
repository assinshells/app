export const CHAT_ERRORS = Object.freeze({
  MESSAGE_EMPTY: "Текст повідомлення порожній",
  MESSAGE_TOO_LONG: "Текст повідомлення занадто довгий",

});

// Зображення-вкладення. Клієнт перед відправленням зменшує/перекодовує
// картинку (див. frontend shared/lib/image.js), але сервер не довіряє
// клієнту: розмір і ТИП перевіряються за магічними байтами.
// SVG і GIF свідомо не дозволені (SVG — вектор XSS, GIF — навантаження).
export const IMAGE_LIMITS = Object.freeze({
  MAX_BYTES: 1024 * 1024, // 1 МБ
  ALLOWED_MIME: Object.freeze(["image/jpeg", "image/png", "image/webp"]),
  // Окремий (суворіший за текстовий) ліміт частоти саме для картинок.
});

export const IMAGE_ERRORS = Object.freeze({
  INVALID_TYPE: "Дозволені лише зображення JPEG, PNG або WebP",
  TOO_LARGE: "Зображення завелике (максимум 1 МБ)",
  NOT_FOUND: "Зображення не знайдено",
});

export const CHAT_LIMITS = Object.freeze({
  MAX_MESSAGE_LENGTH: 300,
  MAX_REFS: 3,
  HISTORY_DEFAULT_LIMIT: 50,
  HISTORY_MAX_LIMIT: 200,
});

// Особисті повідомлення (DM) — окремі помилки/ліміти від публічного чату,
// хоча зараз збігаються за значеннями: це різні сутності (див.
// private_messages в 0000_baseline.sql), і ліміти цілком можуть розійтися в
// майбутньому (наприклад, суворіший рейт-ліміт для особистих повідомлень).
export const DM_ERRORS = Object.freeze({
  MESSAGE_EMPTY: "Текст повідомлення порожній",
  MESSAGE_TOO_LONG: "Текст повідомлення занадто довгий",
  RECIPIENT_NOT_FOUND: "Одержувача не знайдено",
  CANNOT_MESSAGE_SELF: "Не можна надіслати особисте повідомлення самому собі",
  // Незалежно від того, ХТО кого заблокував (одержувач відправника чи
  // навпаки) — повідомлення для відправника однакове, деталі "хто саме"
  // йому знати не потрібно (див. services/privateMessage.service.js).
  BLOCKED: "Не можна надіслати повідомлення цьому користувачу",
});

// Помилки персонального блокування користувачів (features/dm
// DmTriggerButton -> "Заблокувати", див. services/block.service.js).
// Окремо від DM_ERRORS: сама дія (не)блокування — не відправлення
// повідомлення, у неї свій набір відмов.
export const BLOCK_ERRORS = Object.freeze({
  USER_NOT_FOUND: "Користувача не знайдено",
  CANNOT_BLOCK_SELF: "Не можна заблокувати самого себе",
  ALREADY_BLOCKED: "Цей користувач уже заблокований",
  NOT_BLOCKED: "Цей користувач не заблокований",
});

// Помилки списку друзів ("Додати до друзів" в дропдавні ніка, див.
// services/friend.service.js). Окремо від BLOCK_ERRORS — інша сутність
// зі своїм набором відмов, хоч і той самий принцип односторонньої
// персональної дії.
export const FRIEND_ERRORS = Object.freeze({
  USER_NOT_FOUND: "Користувача не знайдено",
  CANNOT_FRIEND_SELF: "Не можна додати самого себе до друзів",
  ALREADY_FRIEND: "Цей користувач уже у друзях",
  NOT_FRIEND: "Цього користувача немає у друзях",
  // Заблокований і доданий у друзі одночасно — суперечливий стан
  // (див. FriendService.addFriend і BlockService.blockUser нижче,
  // де блокування, навпаки, автоматично прибирає з друзів).
  CANNOT_FRIEND_BLOCKED: "Не можна додати до друзів заблокованого користувача",
});

export const DM_LIMITS = Object.freeze({
  MAX_MESSAGE_LENGTH: 300,
  HISTORY_DEFAULT_LIMIT: 50,
  HISTORY_MAX_LIMIT: 200,
});

/**
 * dmChannel — ім'я персональної Socket.IO room користувача, до якої він
 * автоматично приєднується при конекті (див. sockets/dm.socket.js) і не
 * покидає її незалежно від того, в якій публічній кімнаті чату
 * перебуває зараз — це окремий, постійно відкритий канал доставки
 * особистих повідомлень, не пов'язаний з ROOM_JOIN/currentRoom.
 */
export const dmChannel = (userId) => `dm:${userId}`;

// Список кімнат чату. id зберігається в messages.room і використовується як ім'я
// Socket.IO room + ключ у реєстрі присутності (див. sockets/presence.js) —
// тому id вже наявних кімнат змінювати не можна, це ключ у БД.
// "general" — кімната за замовчуванням, збігається з DEFAULT у схемі
// messages.room, тому в неї вже є історичні повідомлення.
export const ROOMS = Object.freeze([
  { id: "general", name: "Головна" },
  { id: "dating", name: "Знайомства" },
  { id: "sex", name: "Секс" },
  { id: "lgbt", name: "ЛГБТ" },
  { id: "bespredel", name: "Бєспрєдєл" },
  { id: "kyiv", name: "Київ" },
  { id: "vinnytsia", name: "Вінниця" },
  { id: "dnipro", name: "Дніпро" },
  { id: "donetsk", name: "Донецьк" },
  { id: "zhytomyr", name: "Житомир" },
  { id: "zaporizhzhia", name: "Запоріжжя" },
  { id: "if", name: "Ів-Франківськ" },
  { id: "kropyvnytskyi", name: "Кропивницький" },
  { id: "crimea", name: "Крим" },
  { id: "luhansk", name: "Луганськ" },
  { id: "lutsk", name: "Луцьк" },
  { id: "lviv", name: "Львів" },
  { id: "mykolaiv", name: "Миколаїв" },
  { id: "odesa", name: "Одеса" },
  { id: "poltava", name: "Полтава" },
  { id: "rivne", name: "Рівне" },
  { id: "sumy", name: "Суми" },
  { id: "ternopil", name: "Тернопіль" },
  { id: "uzhhorod", name: "Ужгород" },
  { id: "kharkiv", name: "Харків" },
  { id: "kherson", name: "Херсон" },
  { id: "khmelnytskyi", name: "Хмельницький" },
  { id: "cherkasy", name: "Черкаси" },
  { id: "chernivtsi", name: "Чернівці" },
  { id: "chernihiv", name: "Чернігів" },
]);

export const ROOM_IDS = Object.freeze(ROOMS.map((room) => room.id));

export const DEFAULT_ROOM = "general";


export const isValidRoom = (room) => ROOM_IDS.includes(room);

export const SOCKET_EVENTS = Object.freeze({
  MESSAGE_SEND: "message:send",
  MESSAGE_NEW: "message:new",
  MESSAGE_ERROR: "message:error",
  // Клієнт явно запитує вступ до кімнати (у т.ч. одразу після
  // конекту — кімната за замовчуванням не призначається автоматично).
  ROOM_JOIN: "room:join",
  ROOM_HISTORY: "room:history",
  // Розсилається всім у конкретній room при зміні її складу —
  // актуальний список учасників (зі статтю) та їх кількість.
  ROOM_USERS: "room:users",
  // Розсилається всім підключеним сокетам при зміні лічильника
  // учасників БУДЬ-ЯКОЇ кімнати — використовується для списку кімнат у сайдбарі,
  // щоб лічильники були живими навіть для кімнат, у яких користувач
  // зараз не перебуває.
  ROOMS_STATE: "rooms:state",
  // Сповіщення про вхід/перехід/вихід користувача — див.
  // broadcastSystemEvent у sockets/chat.socket.js. На відміну від
  // ROOMS_STATE, розсилається НЕ всім підключеним, а лише учасникам
  // конкретної room (io.to(room).emit): "Ласкаво просимо" бачать лише
  // ті, хто зараз у кімнаті, куди увійшли; "переходить у кімнату X" —
  // лише ті, хто залишився в СТАРІЙ кімнаті (звідки користувач пішов).
  SYSTEM_EVENT: "system:event",

  // Зміна статусу доступності (таб "Налаштування", див.
  // constants/auth.constants.js STATUS_VALUES) без виходу/входу в
  // кімнату — клієнт емітить STATUS_UPDATE, сервер персистить у БД,
  // точково оновлює presence-запис поточної кімнати і розсилає
  // ROOM_USERS її учасникам (див. sockets/chat.socket.js).
  STATUS_UPDATE: "status:update",

  // Зміна кольору тексту ("Зовнішній вигляд") — клієнт емітить
  // COLOR_UPDATE, сервер персистить у БД і оновлює socket.data.color,
  // з якого береться колір НАСТУПНИХ повідомлень цього сокета.
  COLOR_UPDATE: "color:update",

  // Зміна жирного/курсивного тексту — аналогічно COLOR_UPDATE.
  TEXT_STYLE_UPDATE: "textStyle:update",

  // Особисті повідомлення (DM) — окремий канал доставки, не пов'язаний
  // з ROOM_JOIN/currentRoom, див. dmChannel вище і sockets/dm.socket.js.
  DM_OPEN: "dm:open",
  DM_HISTORY: "dm:history",
  DM_LIST: "dm:list",
  DM_SEND: "dm:send",
  DM_NEW: "dm:new",
  DM_ERROR: "dm:error",
  // Явне "прочитано" для випадку, коли діалог уже відкритий і нове
  // повідомлення прийшло live через dm:new — dm:open вдруге не
  // викликається (історія вже завантажена), тож без цього окремого
  // події read_at для такого повідомлення не проставився б.
  DM_READ: "dm:read",
  DM_DELETE: "dm:delete",
  DM_CLEARED: "dm:cleared",
  // "Мене (не)заблокував співрозмовник" — адресна подія в персональний
  // канал ІНШОЇ сторони блокування (див. sockets/block.socket.js), щоб
  // уже відкрита в неї DirectMessagesModal з цим діалогом одразу
  // відреагувала (вимкнула форму відправлення / зняла обмеження), не
  // чекаючи наступного dm:open.
  DM_BLOCKED_CHANGED: "dm:blocked_changed",

  // Персональні блокування користувачів — свій канал, той самий
  // dmChannel(userId) (див. dmChannel вище): "Заблокувати" в дропдавні
  // ніка доступне будь-якому користувачу.
  BLOCK_LIST: "block:list",
  BLOCK_ADD: "block:add",
  BLOCK_REMOVE: "block:remove",
  // Розсилається на всі вкладки/пристрої САМОГО блокувальника (інші
  // вкладки того ж акаунта повинні одразу побачити оновлений список
  // заблокованих — наприклад, у сайдбарі відкритому в іншій вкладці).
  BLOCK_UPDATED: "block:updated",

  // Список друзів — той самий персональний канал dmChannel(userId),
  // той самий принцип, що й BLOCK_* вище: "Додати до друзів" у
  // дропдавні ніка доступне будь-якому користувачу, дія одностороння
  // і нікого, крім самого власника списку, не сповіщає.
  FRIEND_LIST: "friend:list",
  FRIEND_ADD: "friend:add",
  FRIEND_REMOVE: "friend:remove",
  // Розсилається на всі вкладки/пристрої власника списку — та сама
  // причина, що й у BLOCK_UPDATED.
  FRIEND_UPDATED: "friend:updated",


  // Одна активна сесія на користувача: нове підключення того самого
  // акаунта витісняє старі — див. sockets/singleSession.js. Старий
  // сокет отримує цю подію безпосередньо перед серверним розривом.
  SESSION_REPLACED: "session:replaced",
  // Пароль змінено — усі сесії акаунта відкликано.
  SESSION_REVOKED: "session:revoked",
  ROOM_USERS_DELTA: "room:users:delta",
  SESSION_EXPIRING: "session:expiring",
  SESSION_EXPIRED: "session:expired",
  SESSION_REAUTH: "session:reauth",
  MESSAGE_DELETED: "message:deleted",
  DM_MESSAGE_DELETED: "dm:message-deleted",
});
