import { useEffect, useState } from "react";
import { fetchModLog, fetchReportImage, fetchReports, resolveReport } from "../api/moderation.api.js";
import { Modal } from "./Modal.jsx";

const TYPES = { message: "Повідомлення", dm: "Особисте", photo: "Фото", profile: "Профіль" };
const REASONS = { abuse: "образи", spam: "спам", sexual: "сексуальний контент", minor: "НЕПОВНОЛІТНІ", other: "інше" };
const when = (value) => new Date(value).toLocaleString("uk-UA");

function Evidence({ id }) {
  const [url, setUrl] = useState(null);
  useEffect(() => () => url && URL.revokeObjectURL(url), [url]);
  // Картинку відкриваємо лише на вимогу: вміст може бути неприйнятним.
  if (url) return <img src={url} alt="Доказ" />;
  return (
    <button
      type="button"
      className="btn btn-sm btn-secondary"
      onClick={() => fetchReportImage(id).then((blob) => setUrl(URL.createObjectURL(blob)), () => {})}
    >
      Показати зображення
    </button>
  );
}

export function ModerationQueue({ onClose }) {
  const [tab, setTab] = useState("reports");
  const [items, setItems] = useState(null);
  const [error, setError] = useState("");
  const [version, setVersion] = useState(0);

  useEffect(() => {
    let alive = true;
    const load = tab === "reports" ? fetchReports().then((d) => d.reports) : fetchModLog().then((d) => d.actions);
    load.then(
      (list) => alive && setItems({ tab, list }),
      (err) => alive && setError(err.message),
    );
    return () => {
      alive = false;
    };
  }, [tab, version]);

  const resolve = async (id, action) => {
    setError("");
    try {
      await resolveReport(id, action);
    } catch (err) {
      setError(err.message);
    }
    setVersion((v) => v + 1);
  };

  const list = items?.tab === tab ? items.list : null;

  return (
    <Modal title="Модерація" onClose={onClose}>
      <div className="mod-queue-buttons mb-2">
        {[["reports", "Скарги"], ["log", "Журнал"]].map(([id, label]) => (
          <button
            key={id}
            type="button"
            className={`btn btn-sm ${tab === id ? "btn-primary" : "btn-secondary"}`}
            onClick={() => setTab(id)}
          >
            {label}
          </button>
        ))}
        <button type="button" className="btn btn-sm btn-secondary" onClick={() => setVersion((v) => v + 1)}>Оновити</button>
      </div>
      {error && <p className="text-danger" role="alert">{error}</p>}
      <div className="mod-queue-body">
        {!list && !error && <p>Завантаження…</p>}
        {list?.length === 0 && <p>{tab === "reports" ? "Відкритих скарг немає" : "Журнал порожній"}</p>}
        {tab === "reports" && list?.map((r) => (
          <div key={r.id} className="mod-queue-item">
            <strong>{TYPES[r.target_type]}: {r.target ?? "видалений акаунт"}</strong> — {REASONS[r.reason]}
            <div>{when(r.created_at)}, скаржиться {r.reporter ?? "видалений акаунт"}</div>
            {r.snapshot_text && <blockquote>{r.snapshot_text}</blockquote>}
            {r.comment && <div>Коментар: {r.comment}</div>}
            {r.has_image && <Evidence id={r.id} />}
            <div className="mod-queue-buttons">
              {r.target_type !== "profile" && (
                <button type="button" className="btn btn-sm btn-primary" onClick={() => resolve(r.id, "delete")}>Видалити вміст</button>
              )}
              <button type="button" className="btn btn-sm btn-secondary" onClick={() => resolve(r.id, "done")}>Заходи вжито</button>
              <button type="button" className="btn btn-sm btn-secondary" onClick={() => resolve(r.id, "dismiss")}>Відхилити</button>
            </div>
          </div>
        ))}
        {tab === "log" && list?.map((a) => (
          <div key={a.id} className="mod-queue-item">
            {when(a.created_at)} — <strong>{a.actor ?? "—"}</strong>: {a.action}
            {a.target && <> → {a.target}</>}
            <div><small>{JSON.stringify(a.details)}</small></div>
          </div>
        ))}
      </div>
      <div className="app-modal-actions">
        <button type="button" className="btn btn-secondary" onClick={onClose}>Закрити</button>
      </div>
    </Modal>
  );
}
