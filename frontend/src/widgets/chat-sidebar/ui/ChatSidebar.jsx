import { Power, X } from "lucide-react";

import { RoomsPanel, UsersPanel } from "@widgets/side-panel";
import { DialogsList } from "@widgets/private-chat";
import { SIDEBAR_TABS, useSidebarStore } from "@shared/lib/sidebarStore.js";
import { useCurrentUserStore } from "@shared/lib/currentUserStore.js";
import { useGalleryReviewStore } from "@shared/lib/galleryReviewStore.js";
import { GALLERY_SECTIONS } from "../model/sections.js";
import { SectionList } from "./SectionList.jsx";
import { SettingsList } from "./SettingsList.jsx";

const TITLES = {
  [SIDEBAR_TABS.ROOMS]: "Кімнати",
  [SIDEBAR_TABS.USERS]: "Користувачі",
  [SIDEBAR_TABS.PRIVATE]: "Приватні повідомлення",
  [SIDEBAR_TABS.GALLERY]: "Фотогалерея",
  [SIDEBAR_TABS.SETTINGS]: "Налаштування",
};

/** ChatSidebar — вміст вкладки, обраної в рейці. */
export function ChatSidebar({
  login,
  users,
  activeRoom,
  roomCounts,
  selectedNicknames,
  onSelectRoom,
  onNicknameClick,
  onStatusChange,
  onColorChange,
  onTextStyleChange,
  logoutModalId,
}) {
  const canReview = useCurrentUserStore((state) => state.canReviewPhotos);
  const pending = useGalleryReviewStore((state) => state.pendingCount);
  const tab = useSidebarStore((state) => state.tab);
  const open = useSidebarStore((state) => state.mobileOpen);
  const close = useSidebarStore((state) => state.closeMobile);

  return (
    <>
      <aside className={`app-sidebar${open ? " is-open" : ""}`} aria-label={TITLES[tab]}>
        <div className="app-sidebar-title">
          <h2>{TITLES[tab]}</h2>
          <button type="button" className="chat-header-btn app-sidebar-close" title="Закрити" aria-label="Закрити" onClick={close}>
            <X size={20} />
          </button>
        </div>

        {tab === SIDEBAR_TABS.ROOMS && (
          <RoomsPanel
            activeRoom={activeRoom}
            roomCounts={roomCounts}
            onSelectRoom={onSelectRoom}
          />
        )}
        {tab === SIDEBAR_TABS.USERS && (
          <UsersPanel
            login={login}
            users={users}
            selectedNicknames={selectedNicknames}
            onNicknameClick={onNicknameClick}
            onStatusChange={onStatusChange}
          />
        )}
        {tab === SIDEBAR_TABS.PRIVATE && <DialogsList onOpen={close} />}
        {tab === SIDEBAR_TABS.GALLERY && (
          <SectionList
            items={GALLERY_SECTIONS}
            storeKey="gallerySection"
            badges={{ common: canReview ? pending : 0 }}
          />
        )}
        {tab === SIDEBAR_TABS.SETTINGS && (
          <>
            <SettingsList
              onColorChange={onColorChange}
              onTextStyleChange={onTextStyleChange}
            />
            <button
              type="button"
              className="app-sidebar-theme-btn app-sidebar-section app-sidebar-logout"
              data-toggle="modal"
              data-target={`#${logoutModalId}`}
            >
              <Power size={18} />
              <span>Вийти</span>
            </button>
          </>
        )}
      </aside>
    </>
  );
}
