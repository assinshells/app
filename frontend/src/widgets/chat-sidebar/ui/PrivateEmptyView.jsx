import { ArrowLeft, MessageCircle } from "lucide-react";

import { useSidebarStore } from "@shared/lib/sidebarStore.js";

/** PrivateEmptyView — вкладка приватних повідомлень без обраного діалогу. */
export function PrivateEmptyView() {
  return (
    <div className="private-view">
      <header className="chat-header">
        <div className="chat-header-inner">
          <div className="chat-header-start">
            <button
              type="button"
              className="chat-header-btn chat-header-back"
              title="До списку діалогів"
              aria-label="До списку діалогів"
              onClick={() => useSidebarStore.setState({ mobileOpen: true })}
            >
              <ArrowLeft size={20} />
            </button>
            <h2 className="chat-brand-title">Приватні повідомлення</h2>
          </div>
        </div>
      </header>

      <div className="private-placeholder">
        <MessageCircle size={40} aria-hidden="true" />
        <p>Оберіть діалог зі списку</p>
      </div>
    </div>
  );
}
