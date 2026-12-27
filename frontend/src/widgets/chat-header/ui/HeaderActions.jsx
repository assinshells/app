import { Images, Settings, Users } from "lucide-react";

import { useAppModalStore } from "@shared/lib/appModalStore.js";
import { useCurrentUserStore } from "@shared/lib/currentUserStore.js";
import { useGalleryReviewStore } from "@shared/lib/galleryReviewStore.js";
import { useRightSidebarStore } from "@shared/lib/rightSidebarStore.js";

/**
 * HeaderActions — іконки модалок у шапці: фотогалерея (з бейджем "чекає
 * перевірки") і налаштування. На телефоні першою додається іконка, що
 * висуває правий сайдбар. Приватний чат і вихід — у лівій рейці (AppRail).
 */
export function HeaderActions({ className = "" }) {
  const sidebarOpen = useRightSidebarStore((state) => state.mobileOpen);
  const toggleSidebar = useRightSidebarStore((state) => state.toggleMobile);

  const galleryOpen = useAppModalStore((state) => state.galleryOpen);
  const settingsOpen = useAppModalStore((state) => state.settingsOpen);
  const openGallery = useAppModalStore((state) => state.openGallery);
  const openSettings = useAppModalStore((state) => state.openSettings);

  const canReviewPhotos = useCurrentUserStore((state) => state.canReviewPhotos);
  const pendingPhotos = useGalleryReviewStore((state) => state.pendingCount);
  const badge = canReviewPhotos ? pendingPhotos : 0;

  return (
    <div className={`chat-header-actions ${className}`.trim()}>
      <button
        type="button"
        className={`chat-header-btn chat-header-sidebar-toggle lg:hidden${sidebarOpen ? " is-active" : ""}`}
        title="Кімнати і користувачі"
        aria-label="Кімнати і користувачі"
        aria-expanded={sidebarOpen}
        onClick={toggleSidebar}
      >
        <Users size={20} />
      </button>

      <button
        type="button"
        className={`chat-header-btn chat-header-gallery${galleryOpen ? " is-active" : ""}`}
        title="Фотогалерея"
        aria-label={badge > 0 ? `Фотогалерея, на перевірці: ${badge}` : "Фотогалерея"}
        aria-haspopup="dialog"
        onClick={openGallery}
      >
        <Images size={20} />
        {badge > 0 && (
          <span className="chat-header-badge badge rounded-(--ui-border-radius) bg-(--ui-danger)">
            {badge > 99 ? "99+" : badge}
          </span>
        )}
      </button>

      <button
        type="button"
        className={`chat-header-btn${settingsOpen ? " is-active" : ""}`}
        title="Налаштування"
        aria-label="Налаштування"
        aria-haspopup="dialog"
        onClick={openSettings}
      >
        <Settings size={20} />
      </button>
    </div>
  );
}
