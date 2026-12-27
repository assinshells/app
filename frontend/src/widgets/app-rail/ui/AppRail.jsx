import { useEffect } from "react";
import { Images, LogOut, MessageCircle, MessagesSquare, Settings, Users } from "lucide-react";

import { useDmStore } from "@features/dm";
import brandImage from "@shared/assets/logo/dump-icon.png";
import { APP_NAME } from "@shared/constants/auth.constants.js";
import { useCurrentUserStore } from "@shared/lib/currentUserStore.js";
import { useGalleryReviewStore } from "@shared/lib/galleryReviewStore.js";
import { SIDEBAR_TABS, useSidebarStore } from "@shared/lib/sidebarStore.js";

/**
 * AppRail — вертикальна рейка ліворуч: логотип угорі, по центру перемикач
 * вкладок сайдбара, унизу вихід.
 */
export function AppRail({ logoutModalId, online }) {
  const canReview = useCurrentUserStore((state) => state.canReviewPhotos);
  const pending = useGalleryReviewStore((state) => state.pendingCount);
  const refreshPending = useGalleryReviewStore((state) => state.refresh);
  const tab = useSidebarStore((state) => state.tab);
  const selectTab = useSidebarStore((state) => state.selectTab);
  const closeConversation = useDmStore((state) => state.closeConversation);
  const unread = useDmStore((state) =>
    Object.values(state.conversations).reduce(
      (sum, convo) => sum + (convo.unreadCount || 0),
      0,
    ),
  );

  useEffect(() => {
    if (canReview) refreshPending();
  }, [canReview, tab, refreshPending]);

  // Вкладки "Загальний чат" і "Користувачі" повертають у загальний чат.
  const select = (id) => {
    if (id !== SIDEBAR_TABS.PRIVATE) closeConversation();
    selectTab(id);
  };

  const items = [
    { id: SIDEBAR_TABS.ROOMS, label: online ? "Загальний чат" : "Загальний чат (підключення…)", Icon: MessagesSquare },
    { id: SIDEBAR_TABS.USERS, label: "Користувачі", Icon: Users },
    { id: SIDEBAR_TABS.PRIVATE, label: "Приватні повідомлення", Icon: MessageCircle, count: unread },
    { id: SIDEBAR_TABS.GALLERY, label: "Фотогалерея", Icon: Images, count: canReview ? pending : 0 },
    { id: SIDEBAR_TABS.SETTINGS, label: "Налаштування", Icon: Settings },
  ];

  return (
    <aside className="app-rail">
      <img src={brandImage} alt={APP_NAME} className="app-rail-logo" />

      <nav className="app-rail-nav" aria-label="Розділи чату">
        {items.map(({ id, label, Icon, count = 0 }) => (
          <button
            key={id}
            type="button"
            className={`app-rail-btn${tab === id ? " is-active" : ""}`}
            title={label}
            aria-label={count > 0 ? `${label}: ${count}` : label}
            aria-pressed={tab === id}
            onClick={() => select(id)}
          >
            <Icon size={22} />
            {count > 0 && <span className="app-rail-badge">{count > 99 ? "99+" : count}</span>}
            {id === SIDEBAR_TABS.ROOMS && (
              <span className={`chat-status-dot app-rail-status ${online ? "is-online" : "is-offline"}`} aria-hidden="true" />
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
