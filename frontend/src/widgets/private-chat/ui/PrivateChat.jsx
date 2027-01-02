import { MessageActions } from "@features/moderation/ui/MessageActions.jsx";
import { SmileyText } from "@shared/ui/smileys";
import { useEffect, useRef } from "react";
import { Ban } from "lucide-react";

import { useDmStore } from "@features/dm";
import { useBlockStore } from "@features/block";
import { ChatComposer } from "@widgets/chat-composer";
import { AppScrollbar } from "@shared/ui/scrollbar";
import { ChatImageButton } from "@shared/ui/image-viewer";
import { formatMessageTime } from "@shared/lib/message.js";
import { useKeepScrollOnPrepend } from "@shared/lib/useKeepScrollOnPrepend.js";

/**
 * PrivateChat — листування з одним співрозмовником у правій частині
 * PrivateChatView. Шапка
 * (назва/"Назад"/закриття) належить модалці, тут лише повідомлення і
 * форма відправлення.
 *
 * Джерело даних — useDmStore (персональний сокет-канал dm:*), той
 * самий, що наповнює список діалогів і лічильник у навбарі.
 */
export function PrivateChat({ login }) {
  const currentUser = useDmStore((state) => state.currentUser);
  const convo = useDmStore((state) => state.conversations[login]);
  const sendMessage = useDmStore((state) => state.sendMessage);

  const blockedByMe = useBlockStore((state) => state.blockedLogins.has(login));
  const loadOlder = useDmStore((state) => state.loadOlder);

  const endRef = useRef(null);
  const listRef = useRef(null);
  useKeepScrollOnPrepend(listRef, convo?.messages?.[0]?.id ?? null);

  const lastId = convo?.messages?.at(-1)?.id;

  // Автопрокрутка до останнього повідомлення — той самий патерн, що й
  // у ChatConversation (порожній якір у кінці
  // списку + scrollIntoView без анімації).
  useEffect(() => {
    endRef.current?.scrollIntoView({ block: "end" });
    // Саме останнє повідомлення: догрузка старіших не повинна прокручувати вниз.
  }, [login, lastId]);

  // ChatComposer очікує відхилений проміс, щоб повернути текст і картинку
  // в поле та показати причину.
  const handleSend = async (text, image) => {
    const result = await sendMessage(login, text, image);
    if (result?.success) return;

    const error = new Error(result?.message ?? "Не вдалося надіслати");
    // У приватному чаті немає відліку кулдауна, тому для цих кодів
    // показуємо текст сервера (інакше підказка одразу зникне).
    if (!["RATE_LIMITED", "MUTED"].includes(result?.code)) {
      error.code = result?.code;
    }
    throw error;
  };

  return (
    <div className="private-chat">
      <div className="private-chat-messages">
        <AppScrollbar>
          <div className="private-chat-messages-list" ref={listRef}>
            {convo?.hasOlder && (
              <div className="text-center">
                <button
                  type="button"
                  className="btn btn-link btn-sm"
                  onClick={() => loadOlder(login)}
                  disabled={convo.loadingOlder}
                >
                  {convo.loadingOlder ? "Завантаження…" : "Показати старіші"}
                </button>
              </div>
            )}
            {convo?.loading ? (
              <div className="private-chat-empty">Завантаження…</div>
            ) : !convo || convo.messages.length === 0 ? (
              <div className="private-chat-empty">
                Повідомлень ще немає. Напишіть перше!
              </div>
            ) : (
              convo.messages.map((message) => (
                <div
                  key={message.id}
                  data-message-id={message.id}
                  className={`private-chat-message ${
                    message.sender === currentUser ? "is-own" : "is-other"
                  }`}
                >
                  <span className="private-chat-message-time">
                    {formatMessageTime(message.timestamp)}
                  </span>
                  {message.text && (
                    <span className="private-chat-message-text">
                      <SmileyText text={message.text} />
                    </span>
                  )}
                  {message.image && <ChatImageButton imageId={message.image.id} />}
                  {message.deleted && <span className="message-deleted">повідомлення видалено</span>}
                  <MessageActions message={message} author={message.sender} kind="dm" />
                </div>
              ))
            )}
            {/* Якір для автопрокрутки (див. ефект вище) — рендериться
                завжди, у т.ч. при порожньому діалозі, щоб ref не
                губився при зміні стану. */}
            <div ref={endRef} />
          </div>
        </AppScrollbar>
      </div>

      {/* blocked — хтось із двох боків заблокував іншого (див.
          useDmStore._loadHistory/_handleBlockedChanged): замість форми
          показуємо причину, щоб не отримувати мовчазне "не вдалося
          надіслати" після спроби. Реальна заборона — на бекенді. */}
      {convo?.blocked || blockedByMe ? (
        <div className="private-chat-blocked-notice">
          <Ban size={16} />
          <span>Не можна надіслати повідомлення цьому користувачу</span>
        </div>
      ) : (
        <ChatComposer
          onSend={handleSend}
          showActions={false}
          placeholder={`Повідомлення для ${login}…`}
        />
      )}
    </div>
  );
}
