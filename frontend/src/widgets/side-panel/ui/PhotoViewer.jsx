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

const social = ({ likes, dislikes, myReaction, commentCount, unread, blocked }) => ({
  likes, dislikes, myReaction, commentCount, unread, blocked,
});

function Composer({ placeholder, onSend, onCancel }) {
  const [text, setText] = useState("");
  const [sending, setSending] = useState(false);

  const submit = async (e) => {
    e.preventDefault();
    if (!text.trim() || sending) return;
    setSending(true);
    if (await onSend(text)) setText("");
    setSending(false);
  };

  return (
    <form className="photo-comment-form" onSubmit={submit}>
      <input
        className="form-control"
        placeholder={placeholder}
        aria-label={placeholder}
        maxLength={MAX_LENGTH}
        autoFocus={Boolean(onCancel)}
        value={text}
        onChange={(e) => setText(e.target.value)}
      />
      <button type="submit" className="btn btn-primary" aria-label="Надіслати" disabled={sending || !text.trim()}>
        <Send size={18} />
      </button>
      {onCancel && (
        <button type="button" className="photo-viewer-close" aria-label="Скасувати відповідь" title="Скасувати" onClick={onCancel}>
          <X size={18} />
        </button>
      )}
    </form>
  );
}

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
  const [replyTo, setReplyTo] = useState(null);
  const [openThreads, setOpenThreads] = useState(() => new Set());
  const [error, setError] = useState(null);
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
    // Є нові коментарі — розгортаємо гілки, щоб відповіді було видно.
    if (data.unread > 0) {
      setOpenThreads(new Set(data.comments.map((c) => c.parentId).filter(Boolean)));
    }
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
    // Esc спершу закриває поле відповіді, потім вікно.
    const onKeyDown = (e) => {
      if (e.key !== "Escape") return;
      if (replyTo) setReplyTo(null);
      else onClose();
    };
    document.addEventListener("keydown", onKeyDown);
    return () => document.removeEventListener("keydown", onKeyDown);
  }, [onClose, replyTo]);

  const run = async (action) => {
    setError(null);
    try {
      await action();
      return true;
    } catch (err) {
      setError(err.message || "Не вдалося виконати дію");
      return false;
    }
  };

  const react = (value) =>
    run(async () => update(social(await reactToPhoto(photo.id, stats.myReaction === value ? 0 : value))));

  const toggleThread = (id, open) =>
    setOpenThreads((prev) => {
      const next = new Set(prev);
      if (open ?? !next.has(id)) next.add(id);
      else next.delete(id);
      return next;
    });

  const send = (text, target) =>
    run(async () => {
      // Відповідь на відповідь лишається в тій самій гілці, тому називаємо адресата.
      const body = target?.parentId ? `@${target.author.login}, ${text}`.slice(0, MAX_LENGTH) : text;
      await apply(await addPhotoComment(photo.id, body, target?.id));
      if (target) {
        toggleThread(target.parentId ?? target.id, true);
        setReplyTo(null);
      }
    });

  const remove = (id) => {
    if (!window.confirm("Видалити коментар?")) return;
    run(async () => {
      await deletePhotoComment(id);
      await apply(await fetchPhotoComments(photo.id));
    });
  };

  const visible = (comments ?? []).filter((c) => !blocked.has(c.author.login));

  const renderComment = (comment) => (
    <div className="photo-comment">
      <div className="photo-comment-head">
        <strong style={{ color: getEffectiveColorHex(comment.author.color, isDark) }}>{comment.author.login}</strong>
        <time>{formatTime(comment.createdAt)}</time>
      </div>
      <p>{comment.body}</p>
      <div className="photo-comment-actions">
        {!stats.blocked && (
          <button type="button" onClick={() => setReplyTo(comment)}><Reply size={13} /> Відповісти</button>
        )}
        {comment.canDelete && (
          <button type="button" aria-label="Видалити коментар" title="Видалити" onClick={() => remove(comment.id)}>
            <Trash2 size={13} />
          </button>
        )}
      </div>
    </div>
  );

  const renderThread = (root) => {
    const replies = visible.filter((c) => c.parentId === root.id);
    const open = openThreads.has(root.id);
    const replying = replyTo && (replyTo.parentId ?? replyTo.id) === root.id;
    return (
      <li key={root.id} className="photo-thread">
        {renderComment(root)}
        {replies.length > 0 && (
          <button type="button" className="photo-thread-toggle" aria-expanded={open} onClick={() => toggleThread(root.id)}>
            {open ? "Сховати відповіді" : `Показати відповіді (${replies.length})`}
          </button>
        )}
        {(open && replies.length > 0) || replying ? (
          <div className="photo-replies">
            {open && replies.map((reply) => <div key={reply.id}>{renderComment(reply)}</div>)}
            {replying && (
              <Composer
                key={replyTo.id}
                placeholder={`Відповідь для ${replyTo.author.login}`}
                onSend={(text) => send(text, replyTo)}
                onCancel={() => setReplyTo(null)}
              />
            )}
          </div>
        ) : null}
      </li>
    );
  };

  const reactionButton = (value, Icon, count, label) => (
    <button
      type="button"
      className={`photo-reaction${stats.myReaction === value ? " is-active" : ""}`}
      aria-pressed={stats.myReaction === value}
      disabled={stats.blocked}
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
        <header className="photo-viewer-head">
          <strong>{photo.owner?.login ?? "Моє фото"}</strong>
          <button type="button" className="photo-viewer-close" aria-label="Закрити" title="Закрити" onClick={onClose}>
            <X size={20} />
          </button>
        </header>
        <div className="photo-viewer-stage">
          <img src={src} alt={photo.owner ? `Фото користувача ${photo.owner.login}` : "Фото з галереї"} />
        </div>
        <div className="photo-viewer-side">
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
                {comments && visible.length === 0 && <li className="gallery-state">Коментарів ще немає</li>}
                {visible.filter((c) => !c.parentId).map(renderThread)}
              </ul>
              {error && <div className="alert alert-danger mx-3 py-2" role="alert">{error}</div>}
              {stats.blocked && <p className="gallery-state">Коментарі й реакції недоступні через блокування.</p>}
              {!replyTo && !stats.blocked && (
                <div className="photo-viewer-composer">
                  <Composer placeholder="Коментар…" onSend={(text) => send(text)} />
                </div>
              )}
            </>
          )}
        </div>
      </div>
    </div>,
    document.body,
  );
}
