import { Fragment, useCallback, useEffect, useRef, useState } from "react";

import { Pause } from "lucide-react";

import { formatMessageTime } from "@shared/lib/message.js";
import { getEffectiveColorHex, getModeratorColorHex } from "@shared/constants/color.constants.js";
import { useIsDarkTheme } from "@shared/lib/theme.js";
import { getSystemVerb, groupByGender, hasRoomLink } from "@shared/lib/systemMessage.js";
import { ROOMS_BY_ID } from "@features/chat/constants/rooms.constants.js";
import { AppScrollbar } from "@shared/ui/scrollbar";
import { SmileyText, limitSmileys } from "@shared/ui/smileys";
import { MessageActions } from "@features/moderation/ui/MessageActions.jsx";
import { ChatImageButton } from "@shared/ui/image-viewer";
import { useKeepScrollOnPrepend } from "@shared/lib/useKeepScrollOnPrepend.js";

const TIME_PREFIX = /^\[(\d{2}:\d{2}:\d{2}(?:, \d{2}:\d{2}:\d{2})*)\](?:\s+|$)/;
const MENTION_PREFIX = /^@(\S+)(?:\s+|$)/;

/**
 * parseMessageText — розбирає префікс, який додає ChatComposer:
 * "@нік1 @нік2 [12:00:00, 12:00:05] текст".
 */
function parseMessageText(text = "") {
  const recipients = [];
  let body = text;
  let match;

  while ((match = body.match(MENTION_PREFIX))) {
    recipients.push(match[1]);
    body = body.slice(match[0].length);
  }

  const timeMatch = body.match(TIME_PREFIX);
  const times = timeMatch ? timeMatch[1].split(", ") : [];
  if (timeMatch) body = body.slice(timeMatch[0].length);

  return { recipients, times, body };
}

/**
 * findByTime — лише для старих повідомлень без refs (час записаний у
 * тексті): одне найближче попереднє з таким часом, спершу від адресатів.
 */
function findByTime(messages, beforeIndex, time, recipients) {
  const earlier = messages
    .slice(0, beforeIndex)
    .filter((m) => m.type !== "system" && formatMessageTime(m.timestamp) === time);

  return earlier.findLast((m) => recipients.includes(m.author)) ?? earlier.at(-1);
}

function getTimeRefs(messages, index, message, legacyTimes, recipients) {
  if (message.refs?.length) {
    // Час форматується в часовому поясі того, хто читає.
    return message.refs.map((ref) => ({
      time: formatMessageTime(ref.timestamp),
      targetId: messages.some((m) => m.id === ref.id) ? ref.id : null,
    }));
  }

  return legacyTimes.map((time) => ({
    time,
    targetId: findByTime(messages, index, time, recipients)?.id ?? null,
  }));
}

// Ближче до низу, ніж цей поріг (px), — вважаємо, що читач унизу.
const BOTTOM_THRESHOLD = 40;

/**
 * renderMessageText — рендерить текст повідомлення, підсвічуючи згадки
 * ніків (наприклад "@login", додане кліком по ніку в ChatComposer):
 *
 *  - згадка САМОГО СЕБЕ — завжди червоним (.nickname-own), щоб
 *    користувач одразу помічав повідомлення, адресовані особисто йому —
 *    так само, як виділений його нік-автор у власних повідомленнях;
 *  - згадка БУДЬ-ЯКОГО ІНШОГО відомого користувача (отримувача
 *    повідомлення) — кольором самого повідомлення (див. messageColor/getColorHex),
 *    тобто кольором, який обрав у налаштуваннях автор повідомлення.
 *
 * knownLogins — Set логінів учасників поточної кімнати (див. roomUsers в
 * ChatLayout), потрібен, щоб не підсвічувати випадкове "@щось" у
 * тексті, що не є реальним ніком.
 */
function renderMessageText(text, currentUser, knownLogins, messageColorHex) {
  const ownMention = currentUser ? `@${currentUser}` : null;

  return text.split(/(\s+)/).map((part, index) => {
    if (ownMention && part === ownMention) {
      return (
        <span key={index} className="nickname-own">
          {part}
        </span>
      );
    }

    const mentionedLogin = part.startsWith("@") ? part.slice(1) : null;
    if (mentionedLogin && knownLogins?.has(mentionedLogin)) {
      return (
        <span key={index} style={{ color: messageColorHex }}>
          {part}
        </span>
      );
    }

    return <SmileyText key={index} text={part} />;
  });
}

/**
 * SystemMessageRow — системне сповіщення про вхід/перехід/вихід
 * (event: 'join'|'switch'|'leave', див. backend sockets/chat.socket.js).
 * Текст без родових форм (не залежить від статі), у кожної події —
 * свій порядок слів:
 *
 *  - join:   "{час} Ласкаво просимо до чату, {Нік}!"
 *  - switch: "{час} {Нік} переходить у кімнату {Назва}"
 *  - leave:  "{час} {Нік} покидає чат"
 *
 * Нік і назва кімнати (для switch) — клікабельні: нік — додає як
 * адресата у форму відправлення (як і в звичайних повідомленнях), кімната —
 * перемикає користувача туди ж.
 *
 * Колір ніка: свій власний — червоний (.nickname-own, той самий акцент,
 * що й усюди в застосунку), чужий — колір, який той користувач
 * обрав у налаштуваннях (див. features/settings).
 */
function SystemMessageRow({ message, currentUser, onNicknameClick, onRoomClick, isDarkTheme }) {
  const timeLabel = formatMessageTime(message.timestamp);
  const roomName = ROOMS_BY_ID[message.room]?.name ?? message.room;

  const renderNickname = ({ login, color }) =>
    login === currentUser ? (
      <span className="nickname-own">{login}</span>
    ) : (
      <button
        type="button"
        className="system-message-nickname-btn"
        title="Додати користувача у форму повідомлення"
        style={{ "--user-color": getEffectiveColorHex(color, isDarkTheme) }}
        onClick={() => onNicknameClick?.(login)}
      >
        {login}
      </button>
    );

  // "зайшов нік1, нік2, зайшла нік3, влізло нік4"
  const groups = groupByGender(message.users).map(({ gender, users }, groupIndex) => {
    const verb = getSystemVerb(message.event, gender);
    return (
      <Fragment key={gender}>
        {groupIndex > 0 && ", "}
        {/* Перехід і вихід починають речення, тому з великої літери. */}
        {groupIndex === 0 && message.event !== "join"
          ? verb.charAt(0).toUpperCase() + verb.slice(1)
          : verb}{" "}
        {users.map((user, i) => (
          <Fragment key={user.login}>
            {i > 0 && ", "}
            {renderNickname(user)}
          </Fragment>
        ))}
      </Fragment>
    );
  });

  const roomEl = hasRoomLink(message.event) ? (
    <button
      type="button"
      className="system-message-room-btn"
      title="Перейти до кімнати"
      onClick={() => onRoomClick?.(message.room)}
    >
      {roomName}
    </button>
  ) : null;

  return (
    <div className="message message-system" data-message-id={message.id}>
      <div className="message-content">
        <span className="message-time">{timeLabel}</span>{" "}
        <span className="system-message-text">
          {message.event === "join" && <>В кімнату {groups}</>}
          {message.event === "switch" && <>{groups} в кімнату {roomEl}</>}
          {message.event === "leave" && <>{groups} з кімнати</>}
        </span>
      </div>
    </div>
  );
}

/**
 * ChatConversation — список повідомлень кімнати.
 *
 * Нік автора (крім власного) і час повідомлення клікабельні:
 * клік передається наверх через onNicknameClick/onTimeClick, щоб
 * ChatComposer міг додати їх як "цілі" відправлення (до 3 ніків і 3 міток
 * часу, див. ChatLayout). Вже обрані значення підсвічуються.
 */
export function ChatConversation({
  messages = [],
  currentUser,
  onNicknameClick,
  onTimeClick,
  onRoomClick,
  selectedNicknames = [],
  selectedTimeIds = [],
  roomUsers = [],
  hasOlder = false,
  loadingOlder = false,
  onLoadOlder,
}) {
  const endRef = useRef(null);
  const listRef = useRef(null);

  // Пауза автопрокрутки: читач дивиться старі повідомлення.
  const [paused, setPaused] = useState(false);
  const pausedRef = useRef(false);
  const rootRef = useRef(null);
  const lastSeenRef = useRef({ firstId: null, lastId: null });

  const updatePaused = useCallback((value) => {
    pausedRef.current = value;
    setPaused(value);
  }, []);

  const getScroller = () => rootRef.current?.closest(".simplebar-content-wrapper");

  useEffect(() => {
    const scroller = getScroller();
    if (!scroller) return undefined;

    let previousTop = scroller.scrollTop;
    const handleScroll = () => {
      const top = scroller.scrollTop;
      const atBottom = scroller.scrollHeight - top - scroller.clientHeight <= BOTTOM_THRESHOLD;

      // Знімаємо паузу лише коли читач сам рухається донизу.
      if (!atBottom) updatePaused(true);
      else if (top > previousTop) updatePaused(false);
      previousTop = top;
    };

    scroller.addEventListener("scroll", handleScroll, { passive: true });
    return () => scroller.removeEventListener("scroll", handleScroll);
  }, [updatePaused]);

  const resume = () => {
    updatePaused(false);
    endRef.current?.scrollIntoView({ block: "end" });
  };

  // Прокрутка до повідомлення і коротке підсвічування.
  const showMessage = (id) => {
    const scroller = getScroller();
    const el = listRef.current?.querySelector(`[data-message-id="${id}"]`);
    if (!scroller || !el) return;

    // Перезапуск анімації при повторному кліку.
    el.classList.remove("is-highlighted");
    void el.offsetWidth;
    el.classList.add("is-highlighted");

    const offset = el.getBoundingClientRect().top - scroller.getBoundingClientRect().top;
    const maxTop = scroller.scrollHeight - scroller.clientHeight;
    const centered = scroller.scrollTop + offset - (scroller.clientHeight - el.offsetHeight) / 2;
    const top = Math.max(0, Math.min(maxTop, centered));

    if (maxTop - top > BOTTOM_THRESHOLD) updatePaused(true);
    scroller.scrollTo({ top, behavior: "smooth" });
  };

  // Тема — щоб colors.color (нік/текст, обраний автором на реєстрації)
  // рендерився правильним відтінком (hex/hexDark, див.
  // getEffectiveColorHex): один і той самий колір інакше виглядає на
  // світлому й темному фоні (наприклад "чорний" на темному фоні без
  // адаптації став би нечитабельним).
  const isDarkTheme = useIsDarkTheme();

  // Множина логінів учасників кімнати — використовується в renderMessageText,
  // щоб підсвітити кольором повідомлення лише реальні згадки ніків,
  // а не будь-який текст, що випадково починається з "@".
  const knownLogins = new Set(roomUsers.map((user) => user.login));

  // Автопрокрутка до нового повідомлення, якщо немає паузи. Власне
  // повідомлення та зміна кімнати паузу знімають.
  useEffect(() => {
    const first = messages[0];
    const last = messages.at(-1);
    const seen = lastSeenRef.current;
    // Історію замінено (інша кімната, перепідключення). Догрузка старіших
    // лишає колишнє перше повідомлення у списку.
    const roomChanged = seen.firstId
      ? !messages.some((m) => m.id === seen.firstId)
      : Boolean(first);
    const ownNew = last?.author === currentUser && last?.id !== seen.lastId;
    lastSeenRef.current = { firstId: first?.id ?? null, lastId: last?.id ?? null };

    if (roomChanged || ownNew) updatePaused(false);
    if (!pausedRef.current) endRef.current?.scrollIntoView({ block: "end" });
  }, [messages, currentUser, updatePaused]);

  useKeepScrollOnPrepend(rootRef, messages[0]?.id ?? null);

  const handleLoadOlder = () => {
    const scroller = getScroller();
    // Без паузи автопрокрутка одразу повернула б читача вниз.
    if (scroller && scroller.scrollHeight > scroller.clientHeight) updatePaused(true);
    onLoadOlder?.();
  };

  return (
    <div className="chat-conversation-wrap">
    <AppScrollbar className="chat-conversation">
      <div className="chat-messages" ref={rootRef}>

        {hasOlder && (
          <div className="text-center">
            <button type="button" className="btn btn-link btn-sm" onClick={handleLoadOlder} disabled={loadingOlder}>
              {loadingOlder ? "Завантаження…" : "Показати старіші"}
            </button>
          </div>
        )}

        {messages.length === 0 ? (
          <div className="chat-empty-state">
            <p>Повідомлень ще немає. Напишіть перше!</p>
          </div>
        ) : (
          <div className="message-list" ref={listRef}>

            {messages.map((message, index) => {
              if (message.type === "system") {
                return (
                  <SystemMessageRow
                    key={message.id}
                    message={message}
                    currentUser={currentUser}
                    onNicknameClick={onNicknameClick}
                    onRoomClick={onRoomClick}
                    isDarkTheme={isDarkTheme}
                  />
                );
              }

              const isOwn = message.author === currentUser;
              const timeLabel = formatMessageTime(message.timestamp);

              const isNicknameSelected = selectedNicknames.includes(message.author);
              const isTimeSelected = selectedTimeIds.includes(message.id);

              // Колір тексту повідомлення — той, що автор обрав на
              // реєстрації, у відтінку під поточну тему глядача
              // (getEffectiveColorHex: hex у світлій темі, hexDark —
              // у темній). Кожен колір, включно з "чорним" і "білим",
              // має свою пару hex/hexDark (див. color.constants.js),
              // тому текст лишається читабельним в обох темах незалежно
              // від того, в якій темі автор його обирав. Нік автора при
              // цьому колір взагалі не змінює — залишається звичайним,
              // крім власного (він завжди червоний, .nickname-own).
              const messageColorHex = message.isModerator
                ? getModeratorColorHex(isDarkTheme)
                : getEffectiveColorHex(message.color, isDarkTheme);

              const parsed = parseMessageText(message.text);
              const { recipients } = parsed;
              // У нових повідомленнях посилання лежать у refs, тож текст
              // у дужках, набраний вручну, не чіпаємо.
              const body = message.refs?.length
                ? message.text.replace(/^(?:@\S+(?:\s+|$))+/, "")
                : parsed.body;
              const timeRefs = getTimeRefs(messages, index, message, parsed.times, recipients);

              return (
                <div
                  key={message.id}
                  data-message-id={message.id}
                  className={`message ${isOwn ? "message-user" : "message-other"}${
                    message.isBot && !message.isModerator ? " message-bot" : ""
                  }`}
                >

                  <div className="message-content">

                    {/* Час — клікабельний завжди: додає мітку часу
                        у форму відправлення (до 3 шт, див. ChatComposer). */}
                    <button
                      type="button"
                      className={`message-time message-time-btn ${
                        isTimeSelected ? "is-selected" : ""
                      }`}
                      title="Додати час у форму повідомлення"
                      onClick={() => onTimeClick?.({ id: message.id, time: timeLabel })}
                    >
                      {timeLabel}
                    </button>{" "}

                    {/* Нік — клікабельний, крім власного: додає
                        адресата у форму відправлення (до 3 шт). */}
                    <span className="message-nick">
                      [
                      {isOwn ? (
                        <span className="message-author nickname-own">
                          {message.author}
                        </span>
                      ) : message.isBot ? (
                        <span className="message-author">{message.author}</span>
                      ) : (
                        <button
                          type="button"
                          className={`message-author message-author-btn ${
                            isNicknameSelected ? "is-selected" : ""
                          }`}
                          title="Додати користувача у форму повідомлення"
                          onClick={() => onNicknameClick?.(message.author)}
                        >
                          {message.author}
                        </button>
                      )}
                      ]
                    </span>{" "}

                    {/* Адресати: "нік1, нік2>" */}
                    {recipients.length > 0 && (
                      <>
                        <span className="message-recipients">
                          {recipients.map((nick, i) => (
                            <Fragment key={`${nick}-${i}`}>
                              {i > 0 && ", "}
                              {nick === currentUser ? (
                                <span className="message-author nickname-own">{nick}</span>
                              ) : (
                                <button
                                  type="button"
                                  className="message-author message-author-btn"
                                  title="Додати користувача у форму повідомлення"
                                  onClick={() => onNicknameClick?.(nick)}
                                >
                                  {nick}
                                </button>
                              )}
                            </Fragment>
                          ))}
                          &gt;
                        </span>{" "}
                      </>
                    )}

                    {/* Посилання на час: клік показує те повідомлення. */}
                    {timeRefs.length > 0 && (
                      <>
                        <span className="message-refs">
                          [
                          {timeRefs.map(({ time, targetId }, i) => (
                            <Fragment key={`${time}-${i}`}>
                              {i > 0 && ", "}
                              {targetId ? (
                                <button
                                  type="button"
                                  className="message-ref-btn"
                                  title="Показати повідомлення"
                                  onClick={() => showMessage(targetId)}
                                >
                                  {time}
                                </button>
                              ) : (
                                <span title="Повідомлення немає у стрічці">{time}</span>
                              )}
                            </Fragment>
                          ))}
                          ]
                        </span>{" "}
                      </>
                    )}

                    {message.deleted && <span className="message-deleted">повідомлення видалено</span>}

                    <span
                      className="message-text"
                      style={{
                        color: messageColorHex,
                        // Жирний/курсив — вибір автора, видно всім.
                        ...(message.bold ? { fontWeight: 700 } : null),
                        ...(message.italic ? { fontStyle: "italic" } : null),
                      }}
                    >
                      {renderMessageText(
                        // Ліміт рахується на все повідомлення, не на слово.
                        limitSmileys(body),
                        currentUser,
                        knownLogins,
                        messageColorHex,
                      )}
                    </span>

                    {/* Вкладення: у стрічці лише посилання, саму картинку
                        (на весь екран поверх вікон) завантажуємо за кліком. */}
                    {message.image && (
                      <>
                        {body ? " " : null}
                        <ChatImageButton imageId={message.image.id} />
                      </>
                    )}
                    <MessageActions message={message} author={message.author} kind="message" />
                  </div>

                </div>
              );
            })}

            <div ref={endRef} />

          </div>
        )}

      </div>
    </AppScrollbar>

    {paused && (
      <button
        type="button"
        className="chat-scroll-paused"
        title="Прокрутку призупинено. Натисніть, щоб перейти до нових"
        aria-label="Прокрутку призупинено. Перейти до нових повідомлень"
        onClick={resume}
      >
        <Pause size={18} />
      </button>
    )}
    </div>
  );
}
