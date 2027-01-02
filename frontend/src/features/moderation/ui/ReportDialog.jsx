import { useState } from "react";
import { sendReport } from "../api/moderation.api.js";
import { useReportStore } from "../model/useReportStore.js";
import { Modal } from "./Modal.jsx";

const REASONS = [
  ["abuse", "Образи або погрози"],
  ["spam", "Спам чи шахрайство"],
  ["sexual", "Небажаний сексуальний контент"],
  ["minor", "Неповнолітня особа"],
  ["other", "Інше"],
];

function ReportForm({ target, onClose }) {
  const [reason, setReason] = useState("abuse");
  const [comment, setComment] = useState("");
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState("");
  const [error, setError] = useState("");

  const submit = async () => {
    setBusy(true);
    setError("");
    try {
      const { type, id, login } = target;
      const { duplicate } = await sendReport({ type, id, login, reason, comment });
      setResult(duplicate ? "Ви вже скаржилися на це" : "Скаргу надіслано");
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <Modal title="Поскаржитися" onClose={onClose}>
      <p className="text-center">{target.label}</p>
      {result ? (
        <p className="text-center" role="status">{result}</p>
      ) : (
        <>
          <select className="form-control mb-2" aria-label="Причина" value={reason} onChange={(e) => setReason(e.target.value)}>
            {REASONS.map(([value, label]) => <option key={value} value={value}>{label}</option>)}
          </select>
          <textarea
            className="form-control"
            aria-label="Коментар"
            placeholder="Коментар (необов’язково)"
            maxLength={500}
            value={comment}
            onChange={(e) => setComment(e.target.value)}
          />
        </>
      )}
      {error && <p className="text-danger text-center" role="alert">{error}</p>}
      <div className="app-modal-actions">
        <button type="button" className="btn btn-secondary" onClick={onClose}>
          {result ? "Закрити" : "Скасувати"}
        </button>
        {!result && (
          <button type="button" className="btn btn-primary" disabled={busy} onClick={submit}>Надіслати</button>
        )}
      </div>
    </Modal>
  );
}

export function ReportDialog() {
  const target = useReportStore((s) => s.target);
  const close = useReportStore((s) => s.close);
  return target ? <ReportForm target={target} onClose={close} /> : null;
}
