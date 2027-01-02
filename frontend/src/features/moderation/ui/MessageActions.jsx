import { useState } from "react";
import { Flag, Trash2 } from "lucide-react";
import { useCurrentUserStore } from "@shared/lib/currentUserStore.js";
import { deleteDirectMessage, deleteMessage } from "../api/moderation.api.js";
import { useReportStore } from "../model/useReportStore.js";
import "./moderation.css";

const AUTHOR_DELETE_MS = 15 * 60_000;

/** Кнопки біля повідомлення; права остаточно перевіряє сервер. */
export function MessageActions({ message, author, kind }) {
  const me = useCurrentUserStore((s) => s.login);
  const role = useCurrentUserStore((s) => s.role);
  const report = useReportStore((s) => s.open);
  const [confirming, setConfirming] = useState(false);
  const [error, setError] = useState("");
  // Час фіксується при монтуванні: рендер лишається чистим.
  const [mountedAt] = useState(() => Date.now());

  if (message.deleted || !/^\d+$/.test(message.id)) return null;
  const own = author === me;
  const staff = kind === "message" && ["moderator", "admin", "superadmin"].includes(role);
  const canDelete = staff || (own && mountedAt - message.timestamp < AUTHOR_DELETE_MS);

  const remove = async () => {
    if (!confirming) return setConfirming(true);
    setConfirming(false);
    try {
      await (kind === "dm" ? deleteDirectMessage : deleteMessage)(message.id);
    } catch (err) {
      setError(err.message);
    }
  };

  return (
    <span className="message-actions">
      {!own && (
        <button
          type="button"
          title="Поскаржитися"
          aria-label="Поскаржитися"
          onClick={() => report({ type: kind, id: message.id, label: `Повідомлення від ${author}` })}
        >
          <Flag size={13} />
        </button>
      )}
      {canDelete && (
        <button type="button" title="Видалити" aria-label="Видалити" onClick={remove} onBlur={() => setConfirming(false)}>
          {confirming ? "Видалити?" : <Trash2 size={13} />}
        </button>
      )}
      {error && <span role="alert">{error}</span>}
    </span>
  );
}
