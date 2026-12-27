import { RoomsPanel, UsersPanel } from "@widgets/side-panel";
import { DialogsList } from "@widgets/private-chat";
import { SIDEBAR_TABS, useSidebarStore } from "@shared/lib/sidebarStore.js";

const TITLES = {
  [SIDEBAR_TABS.ROOMS]: "Кімнати",
  [SIDEBAR_TABS.USERS]: "Користувачі",
  [SIDEBAR_TABS.PRIVATE]: "Приватні повідомлення",
};

/** ChatSidebar — кімнати, учасники кімнати або приватні діалоги. */
export function ChatSidebar({
  login,
  users,
  activeRoom,
  roomCounts,
  selectedNicknames,
  onSelectRoom,
  onNicknameClick,
}) {
  const tab = useSidebarStore((state) => state.tab);
  const open = useSidebarStore((state) => state.mobileOpen);
  const close = useSidebarStore((state) => state.closeMobile);

  return (
    <>
      <aside className={`app-sidebar${open ? " is-open" : ""}`} aria-label={TITLES[tab]}>
        <h2 className="app-sidebar-title">{TITLES[tab]}</h2>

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
          />
        )}
        {tab === SIDEBAR_TABS.PRIVATE && <DialogsList onOpen={close} />}
      </aside>

      {open && (
        <div className="app-sidebar-backdrop" aria-hidden="true" onClick={close} />
      )}
    </>
  );
}
