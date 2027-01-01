import { useCallback, useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { Reply, Send, ThumbsDown, ThumbsUp, Trash2, X } from "lucide-react";

import {
  addPhotoComment,
  deletePhotoComment,
  fetchPhotoComments,
  markCommentsRead,
  reactToPhoto,
} from "@shared/api/gallery.api.js";
import { getEffectiveColorHex } from "@shared/constants/color.constants.js";
import { useBlockStore } from "@features/block";
import { useGalleryActivityStore } from "@shared/lib/galleryActivityStore.js";
import { useIsDarkTheme } from "@shared/lib/theme.js";

const MAX_LENGTH = 500;
const POLL_MS = 15_000;

const formatTime = (value) =>
  new Date(value).toLocaleString("uk-UA", { day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" });

const social = ({ likes, dislikes, myReaction, commentCount, unread }) => ({
  likes, dislikes, myReaction, commentCount, unread,
});

/**
 * PhotoViewer — фото з реакціями та коментарями. Десктоп: фото ліворуч,
 * коментарі праворуч; телефон: фото зверху, коментарі під ним.
 * onChange(id, patch) — оновити лічильники на плитці.
 */
export function PhotoViewer({ photo, src, onClose, onChange, actions = null }) {
  const approved = photo.status === "approved";
  const isDark = useIsDarkTheme();
  const blocked = useBlockStore((state) => state.blockedLogins);

  const [stats, setStats] = useState(() => social(photo));
  const [comments, setComments] = useState(null);
  const [text, setText] = useState("");
  const [replyTo, setReplyTo] = useState(null);
  const [error, setError] = useState(null);
  const [sending, setSending] = useState(false);
  const inputRef = useRef(null);
  const onChangeRef = useRef(onChange);
  useEffect(() => {
    onChangeRef.current = onChange;
  });

  const update = useCallback((next) => {
    setStats(next);
    onChangeRef.current?.(photo.id, next);
  }, [photo.id]);

  // Показані коментарі одразу вважаються прочитаними.
  const apply = useCallback(async (data) => {
    setComments(data.comments);
    update({ ...social(data), unread: 0 });
    const lastId = data.comments.at(-1)?.id;
    if (data.unread > 0 && lastId) {
      const { unread } = await markCommentsRead(photo.id, lastId);
      useGalleryActivityStore.getState().setUnread(unread);
    }
  }, [photo.id, update]);

  useEffect(() => {
    if (!approved) return undefined;
    let cancelled = false;
    const load = () =>
      fetchPhotoComments(photo.id)
        .then((data) => !cancelled && apply(data))
        .catch(() => !cancelled && setError("Не вдалося завантажити коментарі"));
    load();
    const timer = setInterval(load, POLL_MS);
    return () => {
      cancelled = true;
      clearInterval(timer);
    };
  }, [approved, photo.id, apply]);

  useEffect(() => {
    const onKeyDown = (e) => e.key === "Escape" && onClose();
    document.addEventListener("keydown", onKeyDown);
    return () => document.removeEventListener("keydown", onKeyDown);
  }, [onClose]);

  const run = async (action) => {
    setError(null);
    try {
      await action();
    } catch (err) {
      setError(err.message || "Не вдалося виконати дію");
    }
  };

  const react = (value) =>
    run(async () => update(social(await reactToPhoto(photo.id, stats.myReaction === value ? 0 : value))));

  const submit = async (e) => {
    e.preventDefault();
    if (!text.trim() || sending) return;
    setSending(true);
    await run(async () => {
      await apply(await addPhotoComment(photo.id, text, replyTo?.id));
      setText("");
      setReplyTo(null);
    });
    setSending(false);
  };

  const remove = (id) => {
    if (!window.confirm("Видалити коментар?")) return;
    run(async () => {
      await deletePhotoComment(id);
      await apply(await fetchPhotoComments(photo.id));
    });
  };

  const startReply = (comment) => {
    setReplyTo(comment);
    inputRef.current?.focus();
  };

  const visible = (comments ?? []).filter((c) => !blocked.has(c.author.login));
  const repliesOf = (id) => visible.filter((c) => c.parentId === id);

  const renderComment = (comment, isReply) => (
    <li key={comment.id} className={`photo-comment${isReply ? " is-reply" : ""}`}>
      <div className="photo-comment-head">
        <strong style={{ color: getEffectiveColorHex(comment.author.color, isDark) }}>{comment.author.login}</strong>
        <time>{formatTime(comment.createdAt)}</time>
      </div>
      <p>{comment.body}</p>
      <div className="photo-comment-actions">
        <button type="button" onClick={() => startReply(comment)}><Reply size={13} /> Відповісти</button>
        {comment.canDelete && (
          <button type="button" aria-label="Видалити коментар" title="Видалити" onClick={() => remove(comment.id)}>
            <Trash2 size={13} />
          </button>
        )}
      </div>
    </li>
  );

  const reactionButton = (value, Icon, count, label) => (
    <button
      type="button"
      className={`photo-reaction${stats.myReaction === value ? " is-active" : ""}`}
      aria-pressed={stats.myReaction === value}
      aria-label={`${label}: ${count}`}
      title={label}
      onClick={() => react(value)}
    >
      <Icon size={18} /> {count}
    </button>
  );

  return createPortal(
    <div className="photo-viewer" role="dialog" aria-modal="true" aria-label="Фото" onClick={onClose}>
      <div className="photo-viewer-box" onClick={(e) => e.stopPropagation()}>
        <div className="photo-viewer-stage">
          <img src={src} alt={photo.owner ? `Фото користувача ${photo.owner.login}` : "Фото з галереї"} />
        </div>
        <div className="photo-viewer-side">
          <header>
            <strong>{photo.owner?.login ?? "Моє фото"}</strong>
            <button type="button" className="photo-viewer-close" aria-label="Закрити" title="Закрити" onClick={onClose}>
              <X size={20} />
            </button>
          </header>
          {actions && <div className="photo-viewer-actions">{actions}</div>}

          {!approved ? (
            <p className="gallery-state">Реакції та коментарі з’являться після перевірки фото.</p>
          ) : (
            <>
              <div className="photo-viewer-reactions">
                {reactionButton(1, ThumbsUp, stats.likes, "Подобається")}
                {reactionButton(-1, ThumbsDown, stats.dislikes, "Не подобається")}
              </div>
              <ul className="photo-comments">
                {comments && visible.length === 0 && <li className="gallery-state">Напишіть перший коментар</li>}
                {visible.filter((c) => !c.parentId).flatMap((c) => [
                  renderComment(c, false),
                  ...repliesOf(c.id).map((r) => renderComment(r, true)),
                ])}
              </ul>
              {error && <div className="alert alert-danger mx-3 py-2" role="alert">{error}</div>}
              {replyTo && (
                <div className="photo-reply-hint">
                  Відповідь для {replyTo.author.login}
                  <button type="button" aria-label="Скасувати відповідь" onClick={() => setReplyTo(null)}>
                    <X size={14} />
                  </button>
                </div>
              )}
              <form className="photo-comment-form" onSubmit={submit}>
                <input
                  ref={inputRef}
                  className="form-control"
                  placeholder="Коментар…"
                  aria-label="Ваш коментар"
                  maxLength={MAX_LENGTH}
                  value={text}
                  onChange={(e) => setText(e.target.value)}
                />
                <button type="submit" className="btn btn-primary" aria-label="Надіслати" disabled={sending || !text.trim()}>
                  <Send size={18} />
                </button>
              </form>
            </>
          )}
        </div>
      </div>
    </div>,
    document.body,
  );
}
