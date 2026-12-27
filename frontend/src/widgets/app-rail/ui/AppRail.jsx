import { LogOut, MessageCircle, MessagesSquare } from "lucide-react";

import { useDmStore } from "@features/dm";
import brandImage from "@shared/assets/logo/dump-icon.png";
import { APP_NAME } from "@shared/constants/auth.constants.js";
import { useRightSidebarStore } from "@shared/lib/rightSidebarStore.js";
import { useSidePanelStore } from "@shared/lib/sidePanelStore.js";

/**
 * AppRail — вертикальна рейка ліворуч: логотип угорі, по центру перемикач
 * "загальний чат / приватний чат", унизу вихід.
 */
export function AppRail({ logoutModalId }) {
  const privateOpen = useDmStore((state) => state.modalOpen);
  const openPrivate = useDmStore((state) => state.openModal);
  const closePrivate = useDmStore((state) => state.closeModal);
  const unread = useDmStore((state) =>
    Object.values(state.conversations).reduce(
      (sum, convo) => sum + (convo.unreadCount || 0),
      0,
    ),
  );

  // Загальний чат: закриваємо все, що лежить поверх нього.
  const showGeneral = () => {
    closePrivate();
    useSidePanelStore.getState().close();
    useRightSidebarStore.getState().closeMobile();
  };

  return (
    <aside className="app-rail">
      <img src={brandImage} alt={APP_NAME} className="app-rail-logo" />

      <nav className="app-rail-nav" aria-label="Чати">
        <button
          type="button"
          className={`app-rail-btn${privateOpen ? "" : " is-active"}`}
          title="Загальний чат"
          aria-label="Загальний чат"
          aria-current={privateOpen ? undefined : "page"}
          onClick={showGeneral}
        >
          <MessagesSquare size={22} />
        </button>

        <button
          type="button"
          className={`app-rail-btn${privateOpen ? " is-active" : ""}`}
          title="Приватний чат"
          aria-label={
            unread > 0 ? `Приватний чат, непрочитаних: ${unread}` : "Приватний чат"
          }
          aria-haspopup="dialog"
          onClick={openPrivate}
        >
          <MessageCircle size={22} />
          {unread > 0 && (
            <span className="app-rail-badge">{unread > 99 ? "99+" : unread}</span>
          )}
        </button>
      </nav>

      <button
        type="button"
        className="app-rail-btn app-rail-logout"
        title="Вийти"
        aria-label="Вийти"
        aria-haspopup="dialog"
        data-toggle="modal"
        data-target={`#${logoutModalId}`}
      >
        <LogOut size={22} />
      </button>
    </aside>
  );
}
