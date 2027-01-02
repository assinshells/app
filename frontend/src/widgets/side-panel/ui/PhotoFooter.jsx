import { useState } from "react";
import { Flag, MessageSquare, ThumbsDown, ThumbsUp } from "lucide-react";

import { reactToPhoto } from "@shared/api/gallery.api.js";
import { useCurrentUserStore } from "@shared/lib/currentUserStore.js";
import { useReportStore } from "@features/moderation/model/useReportStore.js";

/**
 * PhotoFooter — під фото: нік зліва, справа лайк/дизлайк (повторний клік
 * прибирає реакцію) і коментарі з бейджем непрочитаних.
 */
export function PhotoFooter({ photo, nick, onChange, onOpen }) {
  const [busy, setBusy] = useState(false);
  const me = useCurrentUserStore((s) => s.login);
  const report = useReportStore((s) => s.open);

  const react = async (value) => {
    if (busy) return;
    setBusy(true);
    try {
      const data = await reactToPhoto(photo.id, photo.myReaction === value ? 0 : value);
      onChange(photo.id, { likes: data.likes, dislikes: data.dislikes, myReaction: data.myReaction });
    } catch {
      // лічильники лишаються попередніми
    } finally {
      setBusy(false);
    }
  };

  const reaction = (value, Icon, count, label) => (
    <button
      type="button"
      className={photo.myReaction === value ? "is-active" : ""}
      aria-pressed={photo.myReaction === value}
      disabled={photo.blocked}
      aria-label={`${label}: ${count}`}
      title={photo.blocked ? "Недоступно через блокування" : label}
      onClick={() => react(value)}
    >
      <Icon size={14} /> {count}
    </button>
  );

  return (
    <div className="photo-footer">
      {nick && <span className="photo-footer-nick" title={nick}>{nick}</span>}
      {photo.status === "approved" && (
        <span className="photo-footer-actions">
          {reaction(1, ThumbsUp, photo.likes, "Подобається")}
          {reaction(-1, ThumbsDown, photo.dislikes, "Не подобається")}
          <button type="button" title="Коментарі" aria-label={`Коментарі: ${photo.commentCount}`} onClick={onOpen}>
            <MessageSquare size={14} /> {photo.commentCount}
            {photo.unread > 0 && <b className="photo-stats-unread">+{photo.unread}</b>}
          </button>
          {nick && nick !== me && (
            <button
              type="button"
              title="Поскаржитися"
              aria-label="Поскаржитися на фото"
              onClick={() => report({ type: "photo", id: photo.id, label: `Фото користувача ${nick}` })}
            >
              <Flag size={14} />
            </button>
          )}
        </span>
      )}
    </div>
  );
}
