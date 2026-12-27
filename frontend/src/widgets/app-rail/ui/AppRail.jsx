import { LogOut, MessageCircle, MessagesSquare, Users } from "lucide-react";

import { useDmStore } from "@features/dm";
import brandImage from "@shared/assets/logo/dump-icon.png";
import { APP_NAME } from "@shared/constants/auth.constants.js";
import { SIDEBAR_TABS, useSidebarStore } from "@shared/lib/sidebarStore.js";

/**
 * AppRail — вертикальна рейка ліворуч: логотип угорі, по центру перемикач
 * вкладок сайдбара, унизу вихід.
 */
export function AppRail({ logoutModalId }) {
  const tab = useSidebarStore((state) => state.tab);
  const selectTab = useSidebarStore((state) => state.selectTab);
  const closeConversation = useDmStore((state) => state.closeConversation);
  const unread = useDmStore((state) =>
    Object.values(state.conversations).reduce(
      (sum, convo) => sum + (convo.unreadCount || 0),
      0,
    ),
  );

  // Вкладки "Загальний чат" і "Користувачі" повертають у загальний чат.
  const select = (id) => {
    if (id !== SIDEBAR_TABS.PRIVATE) closeConversation();
    selectTab(id);
  };

  const unreadText = unread > 0 ? `, непрочитаних: ${unread}` : "";
  const items = [
    { id: SIDEBAR_TABS.ROOMS, label: "Загальний чат", Icon: MessagesSquare },
    { id: SIDEBAR_TABS.USERS, label: "Користувачі", Icon: Users },
    { id: SIDEBAR_TABS.PRIVATE, label: "Приватні повідомлення", Icon: MessageCircle },
  ];

  return (
    <aside className="app-rail">
      <img src={brandImage} alt={APP_NAME} className="app-rail-logo" />

      <nav className="app-rail-nav" aria-label="Розділи чату">
        {items.map(({ id, label, Icon }) => (
          <button
            key={id}
            type="button"
            className={`app-rail-btn${tab === id ? " is-active" : ""}`}
            title={label}
            aria-label={id === SIDEBAR_TABS.PRIVATE ? label + unreadText : label}
            aria-pressed={tab === id}
            onClick={() => select(id)}
          >
            <Icon size={22} />
            {id === SIDEBAR_TABS.PRIVATE && unread > 0 && (
              <span className="app-rail-badge">{unread > 99 ? "99+" : unread}</span>
            )}
          </button>
        ))}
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
