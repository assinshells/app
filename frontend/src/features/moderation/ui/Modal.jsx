import { useEffect } from "react";
import { createPortal } from "react-dom";
import "./moderation.css";

export function Modal({ title, onClose, children }) {
  useEffect(() => {
    const onKeyDown = (e) => e.key === "Escape" && onClose();
    document.addEventListener("keydown", onKeyDown);
    document.body.classList.add("modal-open");
    return () => {
      document.removeEventListener("keydown", onKeyDown);
      document.body.classList.remove("modal-open");
    };
  }, [onClose]);

  return createPortal(
    <>
      <div className="modal-backdrop fade show" />
      <div className="modal fade show block" tabIndex="-1" role="dialog" aria-modal="true" aria-label={title}>
        <div className="modal-dialog modal-dialog-centered">
          <div className="modal-content app-modal">
            <div className="modal-body">
              <h5 className="app-modal-title">{title}</h5>
              {children}
            </div>
          </div>
        </div>
      </div>
    </>,
    document.body,
  );
}
