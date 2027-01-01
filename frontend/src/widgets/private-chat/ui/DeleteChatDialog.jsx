import { useEffect, useState } from "react";
import { createPortal } from "react-dom";

import { useDmStore } from "@features/dm";

/** DeleteChatDialog — "видалити чат" (у себе) або "видалити й заблокувати". */
export function DeleteChatDialog({ login, onClose }) {
  const deleteConversation = useDmStore((state) => state.deleteConversation);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);

  useEffect(() => {
    const onKeyDown = (e) => e.key === "Escape" && onClose();
    document.addEventListener("keydown", onKeyDown);
    return () => document.removeEventListener("keydown", onKeyDown);
  }, [onClose]);

  const remove = async (block) => {
    setBusy(true);
    setError(null);
    const result = await deleteConversation(login, block);
    if (result?.success) return onClose();
    setError(result?.message ?? "Не вдалося видалити чат");
    setBusy(false);
  };

  return createPortal(
    <div className="dm-delete-overlay" onClick={onClose}>
      <div
        className="dm-delete-box"
        role="alertdialog"
        aria-modal="true"
        aria-label={`Видалити чат з ${login}`}
        onClick={(e) => e.stopPropagation()}
      >
        <h3>Видалити чат з {login}?</h3>
        <p><strong>Видалити чат</strong>: переписка зникне лише у вас. Співрозмовник її бачитиме.</p>
        <p>
          <strong>Видалити й заблокувати</strong>: переписка зникне у вас обох (копія зберігається на сервері), а {login} не зможе
          писати вам, коментувати ваші фото й реагувати на них. Повернути її в чат не можна.
        </p>
        {error && <div className="alert alert-danger py-2" role="alert">{error}</div>}
        <button type="button" className="btn btn-outline-danger" disabled={busy} onClick={() => remove(false)}>
          Видалити чат
        </button>
        <button type="button" className="btn btn-danger" disabled={busy} onClick={() => remove(true)}>
          Видалити й заблокувати
        </button>
        <button type="button" className="btn btn-secondary" autoFocus onClick={onClose}>
          Скасувати
        </button>
      </div>
    </div>,
    document.body,
  );
}
