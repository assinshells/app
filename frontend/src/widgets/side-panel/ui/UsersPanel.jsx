import { useEffect, useMemo, useState } from "react";
import { Ban, Camera, ChevronDown, LockOpen, Send, UserMinus, UserPlus } from "lucide-react";

import { useFriendStore, FriendsList } from "@features/friends";
import { useBlockStore, BlockedUsersList } from "@features/block";
import { useDmStore } from "@features/dm";
import { useGalleryActivityStore } from "@shared/lib/galleryActivityStore.js";
import { SIDEBAR_TABS, useSidebarStore } from "@shared/lib/sidebarStore.js";
import { getEffectiveColorHex } from "@shared/constants/color.constants.js";
import {
  STATUS_OPTIONS,
  DEFAULT_STATUS,
  getStatusLabel,
} from "@shared/constants/status.constants.js";
import { useCurrentUserStore } from "@shared/lib/currentUserStore.js";
import { StatusIcon } from "@shared/ui/status-icon";
import { useIsDarkTheme } from "@shared/lib/theme.js";
import { AppScrollbar } from "@shared/ui/scrollbar";

// Групи за статтю (значення gender збігаються з backend GENDER_VALUES);
// група без match — "Інші": "unknown" і будь-яке невідоме/порожнє значення.
const GENDER_GROUPS = [
  { key: "male", label: "Чоловіки", match: "male" },
  { key: "female", label: "Жінки", match: "female" },
  { key: "other", label: "Інші", match: null },
];
const KNOWN_GENDERS = new Set(["male", "female"]);

// Фільтр угорі списку: "all" показує всі групи, решта — лише один список.
const FILTERS = [
  { key: "all", label: "Усі" },
  { key: "male", label: "Чоловіки" },
  { key: "female", label: "Жінки" },
  { key: "other", label: "Інші" },
  { key: "friends", label: "Друзі" },
  { key: "blocked", label: "Заблоковані" },
];

/**
 * UsersPanel — зверху випадаючий список власного статусу, далі
 * учасники поточної кімнати, розділені за статтю:
 * "Чоловіки (N)", "Жінки (N)", "Інші (N)" (стать не вказано). Кожна
 * група розкривається/згортається кліком по заголовку (шеврон справа).
 * Усередині групи друзі йдуть першими (жирним), решта — за алфавітом.
 *
 * Після груп за статтю в кінці вкладки йдуть персональні списки
 * "Друзі (N)" і "Заблоковані (N)" (раніше були в налаштуваннях профілю).
 *
 * Клік по ніку додає людину адресатом у форму повідомлення
 * (onNicknameClick), меню дій (особисте, друзі, блокування) відкривається
 * кнопкою "три крапки" у формі повідомлення, коли нік додано.
 */
export function UsersPanel({
  login,
  users,
  selectedNicknames = [],
  onNicknameClick,
  onStatusChange,
}) {
  const status = useCurrentUserStore((state) => state.status) ?? DEFAULT_STATUS;
  const friendLogins = useFriendStore((state) => state.friendLogins);
  const friendsCount = useFriendStore((state) => state.friends.length);
  const blockedCount = useBlockStore((state) => state.blocked.length);
  const blockedLogins = useBlockStore((state) => state.blockedLogins);
  const requestBlock = useBlockStore((state) => state.requestBlock);
  const unblockUser = useBlockStore((state) => state.unblockUser);
  const addFriend = useFriendStore((state) => state.addFriend);
  const removeFriend = useFriendStore((state) => state.removeFriend);
  const isDarkTheme = useIsDarkTheme();

  const photoOwners = useGalleryActivityStore((state) => state.owners);
  const refreshOwners = useGalleryActivityStore((state) => state.refreshOwners);
  // Склад кімнати змінився — оновлюємо, у кого є фото.
  useEffect(() => {
    refreshOwners();
  }, [users.length, refreshOwners]);

  const openPhotos = (nick) => {
    useGalleryActivityStore.getState().showOwner(nick);
    useDmStore.getState().closeConversation();
    useSidebarStore.setState({ tab: SIDEBAR_TABS.GALLERY, gallerySection: "common", mobileOpen: false });
  };

  const writePrivate = (user) => {
    useDmStore.getState().openConversation(user.login, user.color);
    useSidebarStore.getState().closeMobile();
  };

  const renderPhotoButton = (user) =>
    photoOwners.has(user.login) && (
      <button
        type="button"
        className="user-action"
        title="Фото користувача"
        aria-label={`Фото користувача ${user.login}`}
        onClick={() => openPhotos(user.login)}
      >
        <Camera size={15} />
      </button>
    );

  const renderAction = (label, Icon, onClick, className = "") => (
    <button type="button" className={`user-action ${className}`} title={label} aria-label={label} onClick={onClick}>
      <Icon size={15} />
    </button>
  );

  // Стан розгортання груп: за замовчуванням групи за статтю розгорнуті,
  // "Друзі" і "Заблоковані" — згорнуті. Явно змінені користувачем значення
  // лишаються, навіть якщо група тимчасово зникає (порожня).
  const [expanded, setExpanded] = useState({});
  const [filter, setFilter] = useState("all");
  const isExpanded = (key, defaultOpen = true) => expanded[key] ?? defaultOpen;
  const toggleGroup = (key, defaultOpen = true) =>
    setExpanded((prev) => ({ ...prev, [key]: !(prev[key] ?? defaultOpen) }));

  const groups = useMemo(() => {
    // Друзі першими, далі за алфавітом.
    const sorted = [...users].sort((a, b) => {
      const friendDiff =
        Number(friendLogins.has(b.login)) - Number(friendLogins.has(a.login));
      return friendDiff || a.login.localeCompare(b.login);
    });

    return GENDER_GROUPS.map((group) => ({
      ...group,
      users: sorted.filter((user) =>
        group.match
          ? user.gender === group.match
          : !KNOWN_GENDERS.has(user.gender),
      ),
    })).filter((group) => group.users.length > 0);
  }, [users, friendLogins]);

  const renderUser = (user) => {
    const isOwn = user.login === login;
    const isSelected = selectedNicknames.includes(user.login);
    const isFriendUser = friendLogins.has(user.login);
    const isBlockedUser = blockedLogins.has(user.login);

    return (
      <div
        key={user.id ?? user.login}
        className={`app-sidebar-online-item${isBlockedUser ? " is-blocked" : ""}`}
      >
        {isOwn ? (
          <span className="app-sidebar-online-name nickname-own">
            <span
              className="app-sidebar-status-emoji"
              title={getStatusLabel(user.status)}
            >
              <StatusIcon status={user.status} />
            </span>
            {user.login}
          </span>
        ) : null}
        {isOwn ? renderPhotoButton(user) : (
          <>
            <button
              type="button"
              className={`app-sidebar-online-name app-sidebar-online-name-btn ${
                isSelected ? "is-selected" : ""
              } ${isFriendUser ? "is-friend" : ""}`}
              title={`${isFriendUser ? "Друг · " : ""}${getStatusLabel(
                user.status,
              )} · Додати користувача у форму повідомлення`}
              style={{
                "--user-color": getEffectiveColorHex(user.color, isDarkTheme),
              }}
              onClick={() => onNicknameClick?.(user.login)}
            >
              <span className="app-sidebar-status-emoji">
                <StatusIcon status={user.status} />
              </span>
              {user.login}
            </button>
            {!isBlockedUser && (
              <>
                {renderPhotoButton(user)}
                {renderAction(`Приватне повідомлення для ${user.login}`, Send, () => writePrivate(user))}
                {isFriendUser
                  ? renderAction(`Видалити ${user.login} з друзів`, UserMinus, () => removeFriend(user.login), "is-on")
                  : renderAction(`Додати ${user.login} в друзі`, UserPlus, () => addFriend(user.login))}
              </>
            )}
            {isBlockedUser
              ? renderAction(`Розблокувати ${user.login}`, LockOpen, () => unblockUser(user.login), "is-danger")
              : renderAction(`Заблокувати ${user.login}`, Ban, () => requestBlock(user.login))}
          </>
        )}
      </div>
    );
  };

  // Заголовок-кнопка розкривного списку: назва (N) і шеврон наприкінці.
  const renderGroup = ({ key, label, count, defaultOpen = true, children }) => {
    const open = isExpanded(key, defaultOpen);
    return (
      <div key={key} className="app-panel-group">
        <button
          type="button"
          className="app-panel-group-toggle"
          aria-expanded={open}
          onClick={() => toggleGroup(key, defaultOpen)}
        >
          <span className="app-panel-group-toggle-label">
            {label} ({count})
          </span>
          <ChevronDown
            size={16}
            className={`app-panel-group-chevron ${open ? "is-open" : ""}`}
          />
        </button>
        {open && children}
      </div>
    );
  };

  const isEmpty = groups.length === 0;
  const filtered = groups.find((group) => group.key === filter)?.users ?? [];

  return (
    <>
      <div className="app-sidebar-status">
        <StatusIcon status={status} size={14} />
        <select
          className="form-select form-select-sm"
          aria-label="Ваш статус"
          value={status}
          onChange={(e) => onStatusChange?.(e.target.value)}
        >
          {STATUS_OPTIONS.map(({ value, label }) => (
            <option key={value} value={value}>
              {label}
            </option>
          ))}
        </select>
      </div>

      <div className="app-users-filter" role="group" aria-label="Фільтр списку">
        {FILTERS.map(({ key, label }) => (
          <button
            key={key}
            type="button"
            className={`app-users-filter-btn${filter === key ? " is-active" : ""}`}
            aria-pressed={filter === key}
            onClick={() => setFilter(key)}
          >
            {label}
          </button>
        ))}
      </div>

      <AppScrollbar className="app-panel-scroll">
        {filter === "friends" && <FriendsList />}
        {filter === "blocked" && <BlockedUsersList />}
        {["male", "female", "other"].includes(filter) &&
          (filtered.length ? (
            <div className="app-sidebar-list">{filtered.map(renderUser)}</div>
          ) : (
            <div className="app-sidebar-empty">Нікого немає</div>
          ))}
        {filter === "all" && (
          <>
            {isEmpty ? (
              <div className="app-sidebar-empty">
                У кімнаті поки нікого немає
              </div>
            ) : (
              <div className="app-sidebar-list">
                {groups.map((group) =>
                  renderGroup({
                    key: group.key,
                    label: group.label,
                    count: group.users.length,
                    children: group.users.map(renderUser),
                  }),
                )}
              </div>
            )}

            {/* Персональні списки — завжди в кінці, після всіх груп. */}
            <div className="app-sidebar-list">
              {renderGroup({
                key: "friends",
                label: "Друзі",
                count: friendsCount,
                defaultOpen: false,
                children: <FriendsList />,
              })}
              {renderGroup({
                key: "blocked",
                label: "Заблоковані",
                count: blockedCount,
                defaultOpen: false,
                children: <BlockedUsersList />,
              })}
            </div>
          </>
        )}
      </AppScrollbar>
    </>
  );
}
