import { useEffect, useMemo, useState } from "react";

import { AppRail } from "@widgets/app-rail";
import { ChatConversation } from "@widgets/chat-conversation";
import { ChatComposer } from "@widgets/chat-composer";
import { LogoutConfirmModal } from "@features/auth/logout/ui/LogoutConfirmModal.jsx";
import { SidePanel } from "@widgets/side-panel";
import { ChatSidebar, PrivateChatView, SectionView } from "@widgets/chat-sidebar";
import {
  updateColor as updateColorRest,
  updateTextStyle as updateTextStyleRest,
} from "@shared/api/profile.api.js";
import { useChatSocket } from "@features/chat";
import { useDmStore, DmToast } from "@features/dm";
import { useBlockStore, BlockConfirmModal } from "@features/block";
import { useFriendStore } from "@features/friends";
import { RoleManageModal } from "@features/roles";
import {
  KickModal,
  BanModal,
  BannedScreen,
  SessionReplacedScreen,
  ConfinementBanner,
  RoomBanNoticeBanner,
} from "@features/moderation";
import { ROOMS_BY_ID } from "@features/chat/constants/rooms.constants.js";
import { useCurrentUserStore } from "@shared/lib/currentUserStore.js";
import { useSidePanelStore } from "@shared/lib/sidePanelStore.js";
import { SIDEBAR_TABS, useSidebarStore } from "@shared/lib/sidebarStore.js";

// Скільки ніків/міток часу можна одночасно прикріпити до повідомлення
// через клік по ніку/часу в ChatConversation.
const MAX_TARGETS = 3;

// id модалки підтвердження виходу (кнопка-тригер — унизу лівої рейки,
// див. AppRail).
const LOGOUT_MODAL_ID = "logoutConfirmModal";

export function ChatLayout({ login, initialRoom, onLogout }) {
  // useDmStore потрібен свій логін, щоб за вхідним dm:new {sender,
  // recipient} розуміти, хто тут "співрозмовник" (див. _handleIncoming).
  useEffect(() => {
    useDmStore.getState().setCurrentUser(login);
  }, [login]);

  const {
    activeRoom,
    switchRoom,
    messages,
    connected,
    roomCounts,
    roomUsers,
    sendMessage,
    cooldownMs,
    roomBan,
    confinement,
    roomBanNotice,
    banInfo,
    sessionReplaced,
    reclaimSession,
    joinError,
    dismissJoinError,
    updateStatus,
    updateColor,
    updateTextStyle,
  } = useChatSocket({
    enabled: Boolean(login),
    initialRoom,
  });

  // Тиха синхронізація зведення особистих діалогів одразу після
  // встановлення/відновлення з'єднання — без цього бейдж лічильника в
  // рейці (AppRail) лишався б порожнім аж до першого ручного
  // відкриття інбоксу: conversations на старті сесії порожній, і
  // ніщо, крім openInbox (клік по іконці "Пошта"), його раніше не
  // наповнювало. Спрацьовує і на перший конект, і на кожне
  // перепідключення (наприклад, якщо мережа моргнула, поки прилітали
  // офлайн-повідомлення) — саме той сценарій "написали, поки я був
  // офлайн, зайшов — лічильник мовчить".
  useEffect(() => {
    if (!login || !connected) return;
    useDmStore.getState().syncList();
  }, [login, connected]);

  // Персональні блокування (див. features/block/model/useBlockStore.js):
  // синхронізуємо одразу після конекту, тим самим принципом, що й
  // useDmStore.syncList вище — без цього вкладка "Заблоковані" в
  // сайдбарі лишалася б порожньою аж до першого відкриття, а
  // заблоковані користувачі не зникали б із чату/списку до неї.
  useEffect(() => {
    if (!login || !connected) return;
    useBlockStore.getState().syncList();
  }, [login, connected]);

  // Список друзів (див. features/friends/model/useFriendStore.js): той
  // самий принцип синхронізації одразу після конекту, що й
  // useBlockStore вище — без цього вкладка "Друзі" в сайдбарі лишалася
  // б порожньою аж до першого відкриття.
  useEffect(() => {
    if (!login || !connected) return;
    useFriendStore.getState().syncList();
  }, [login, connected]);

  // blockedLogins — підписка на сам Set (а не на функцію isBlocked),
  // щоб компонент коректно перерендерився при зміні списку заблокованих
  // (нова/старий Set — різні референси, isBlocked-функція сама по собі
  // стабільна і не викликала б ререндер).
  const blockedLogins = useBlockStore((state) => state.blockedLogins);

  // Заблокований користувач "повністю ігнорується" ЛИШЕ для того, хто
  // його заблокував: зникає зі списку онлайн (roomUsers) і з публічного
  // чату (messages, включно із системними подіями вхід/вихід/перехід).
  // Це персональна фільтрація перегляду на фронтенді (а не серверне
  // приховування) — інші учасники кімнати й далі бачать заблокованого
  // користувача як звичайного, і історія/лічильники кімнати на бекенді
  // не змінюються.
  const visibleRoomUsers = useMemo(
    () => roomUsers.filter((user) => !blockedLogins.has(user.login)),
    [roomUsers, blockedLogins],
  );

  const visibleMessages = useMemo(
    () =>
      messages.filter((message) => {
        const author =
          message.type === "system" ? message.login : message.author;
        return !blockedLogins.has(author);
      }),
    [messages, blockedLogins],
  );

  // targetNicknames / targetTimes — "цілі" повідомлення, зібрані кліками
  // по ніку/часу в ChatConversation, до MAX_TARGETS кожного. Живуть
  // тут, а не в ChatComposer, тому що заповнюються з сусіднього
  // компонента (ChatConversation) — спільний стан двох "дітей".
  const [targetNicknames, setTargetNicknames] = useState([]);
  const [targetTimes, setTargetTimes] = useState([]);

  // Адресат для меню дій ("три крапки" у формі): останній доданий нік
  // і його колір (з учасників кімнати; якщо вже вийшов — без кольору).
  const lastTargetLogin = targetNicknames[targetNicknames.length - 1];
  const actionTarget = lastTargetLogin
    ? {
        login: lastTargetLogin,
        color: roomUsers.find((user) => user.login === lastTargetLogin)?.color,
      }
    : null;

  // Права панель — лише профіль іншого користувача (useSidePanelStore);
  // кімнати, користувачі й діалоги — у лівому сайдбарі, налаштування,
  // галерея, налаштування й особисті — вкладки рейки.
  const sidePanel = useSidePanelStore((state) => state.panel);
  const closeSidePanel = useSidePanelStore((state) => state.close);

  // Приватний діалог, що замінює загальний чат.
  const privateLogin = useDmStore((state) => state.panelLogin);

  // Розділ галереї чи налаштувань, що займає місце чату.
  const tab = useSidebarStore((state) => state.tab);
  const section = useSidebarStore((state) =>
    state.tab === SIDEBAR_TABS.GALLERY
      ? state.gallerySection
      : state.tab === SIDEBAR_TABS.SETTINGS
        ? state.settingsSection
        : null,
  );
  const covered = Boolean(privateLogin || section);

  // Телефон: сайдбар відкривається іконками нижньої панелі.
  const sidebarOpen = useSidebarStore((state) => state.mobileOpen);
  const closeSidebar = useSidebarStore((state) => state.closeMobile);

  // Escape закриває праву панель профілю — але не поверх відкритої
  // модалки, яка сама обробляє Escape.
  useEffect(() => {
    if (!sidePanel) return undefined;

    const handleKeyDown = (e) => {
      if (e.key !== "Escape") return;
      if (document.querySelector(".modal.show")) return;
      closeSidePanel();
    };

    document.addEventListener("keydown", handleKeyDown);
    return () => document.removeEventListener("keydown", handleKeyDown);
  }, [sidePanel, closeSidePanel]);

  // Escape закриває висувний сайдбар (телефон).
  useEffect(() => {
    if (!sidebarOpen) return undefined;

    const handleKeyDown = (e) => {
      if (e.key !== "Escape") return;
      if (document.querySelector(".modal.show")) return;
      closeSidebar();
    };

    document.addEventListener("keydown", handleKeyDown);
    return () => document.removeEventListener("keydown", handleKeyDown);
  }, [sidebarOpen, closeSidebar]);

  // Статус доступності поточного користувача (Налаштування → Статус,
  // див. @widgets/side-panel/ui/StatusView). Джерело правди —
  // useCurrentUserStore: заповнюється з GET /api/auth/me при завантаженні
  // і оптимістично оновлюється одразу після успішного status:update
  // (handleStatusChange нижче).
  const handleStatusChange = (status) => {
    updateStatus(status)
      .then(() => useCurrentUserStore.getState().setStatus(status))
      .catch(() => {
        // Немає з'єднання або сервер відхилив — просто лишаємо
        // попередній статус, окремого UI для помилки тут не потрібно
        // (той самий підхід, що й для теми/кольору в цьому файлі).
      });
  };

  // "Зовнішній вигляд" (колір, жирний, курсив): спочатку через сокет —
  // тоді нові повідомлення одразу йдуть оновленим стилем. Якщо сокет
  // недоступний, зберігаємо через REST: у БД зміна є, але сокет
  // підхопить її лише після повторного входу. Повертає
  // { applied: true|false } — applied=false означає "потрібно перезайти".
  const saveAppearance = async (viaSocket, viaRest, onSaved) => {
    try {
      await viaSocket();
      onSaved();
      return { applied: true };
    } catch {
      await viaRest();
      onSaved();
      return { applied: false };
    }
  };

  const handleColorChange = (color) =>
    saveAppearance(
      () => updateColor(color),
      () => updateColorRest(color),
      () => useCurrentUserStore.getState().setColor(color),
    );

  const handleTextStyleChange = (style) =>
    saveAppearance(
      () => updateTextStyle(style),
      () => updateTextStyleRest(style),
      () => useCurrentUserStore.getState().setTextStyle(style),
    );

  const activeRoomName = ROOMS_BY_ID[activeRoom]?.name;

  const handleSelectRoom = (roomId) => {
    useDmStore.getState().closeConversation();
    switchRoom(roomId);
    closeSidebar();
    // Ніки/час обиралися з повідомлень поточної кімнати — при переході
    // в іншу кімнату вони втрачають сенс.
    setTargetNicknames([]);
    setTargetTimes([]);
  };

  const handleNicknameClick = (nickname) => {
    setTargetNicknames((prev) => {
      if (prev.includes(nickname) || prev.length >= MAX_TARGETS) return prev;
      return [...prev, nickname];
    });
  };

  // Клік по ніку у вкладці "Користувачі". Нік додається адресатом у
  // форму публічного чату — тож на телефоні ховаємо сайдбар, щоб одразу
  // можна було писати.
  const handlePanelNicknameClick = (nickname) => {
    handleNicknameClick(nickname);
    closeSidebar();
  };

  // target — {id, time}: конкретне повідомлення, а не лише його час.
  const handleTimeClick = (target) => {
    setTargetTimes((prev) => {
      if (prev.some((t) => t.id === target.id) || prev.length >= MAX_TARGETS) return prev;
      return [...prev, target];
    });
  };

  const handleRemoveNickname = (nickname) => {
    setTargetNicknames((prev) => prev.filter((n) => n !== nickname));
  };

  const handleRemoveTime = (id) => {
    setTargetTimes((prev) => prev.filter((t) => t.id !== id));
  };

  const handleClearTargets = () => {
    setTargetNicknames([]);
    setTargetTimes([]);
  };

  // Відновлює цілі, якщо відправлення повідомлення не вдалося (ChatComposer
  // вже встиг оптимістично очистити їх перед відправленням).
  const handleRestoreTargets = ({ nicknames, times }) => {
    setTargetNicknames(nicknames);
    setTargetTimes(times);
  };

  // Права панель — профіль іншого користувача.
  const sidePanelNode = sidePanel ? (
    <SidePanel onClose={closeSidePanel} users={visibleRoomUsers} />
  ) : null;

  // Глобальний бан — рендеримо ЗАМІСТЬ усього чату. Важливо: перевірка
  // йде ПІСЛЯ всіх hooks вище (useState/useEffect для сайдбара, цілей
  // тощо) — banInfo може з'явитися вже після монтування (жива подія
  // moderation:banned), і якби early return стояв РАНІШЕ якогось hook,
  // кількість викликаних hooks між рендерами різнилася б (порушення
  // Rules of Hooks). Тут гілкується лише JSX, hooks усі й завжди викликані.
  if (banInfo) {
    return <BannedScreen banInfo={banInfo} onLogout={onLogout} />;
  }

  if (sessionReplaced) {
    return <SessionReplacedScreen onReclaim={reclaimSession} onLogout={onLogout} />;
  }

  return (
    <div className="layout-wrapper app-layout">
      <AppRail logoutModalId={LOGOUT_MODAL_ID} online={connected} />

      <ChatSidebar
        login={login}
        users={visibleRoomUsers}
        activeRoom={activeRoom}
        roomCounts={roomCounts}
        selectedNicknames={targetNicknames}
        onSelectRoom={handleSelectRoom}
        onNicknameClick={handlePanelNicknameClick}
        logoutModalId={LOGOUT_MODAL_ID}
      />

      <div className="user-chat">
        {/* Загальний чат лишається змонтованим: чернетка й прокрутка зберігаються. */}
        <div className="chat-main" inert={covered}>
          <h1 className="sr-only">{activeRoomName}</h1>
          {!connected && (
            <div className="chat-offline" role="status">Підключення…</div>
          )}
          <ConfinementBanner confinement={confinement} />
          <RoomBanNoticeBanner notice={roomBanNotice} />
          {roomBan && (
            <div className="alert alert-danger m-2 mb-0 py-2 px-4 text-[0.875em]">
              Вас заблоковано в цій кімнаті
              {roomBan.expiresAt
                ? ` до ${new Date(roomBan.expiresAt).toLocaleString()}`
                : " назавжди"}
              {roomBan.reason ? ` · Причина: ${roomBan.reason}` : ""}
            </div>
          )}
          {joinError && (
            <div className="alert alert-warning m-2 mb-0 py-2 px-4 text-[0.875em] flex items-center justify-between">
              <span>
                {joinError.message || "Не вдалося приєднатися до кімнати"}
                {joinError.details?.expiresAt &&
                  ` · до ${new Date(joinError.details.expiresAt).toLocaleString()}`}
              </span>
              <button
                type="button"
                className="btn-close ms-2"
                aria-label="Закрити"
                onClick={dismissJoinError}
              />
            </div>
          )}
          <ChatConversation
            messages={visibleMessages}
            currentUser={login}
            onNicknameClick={handleNicknameClick}
            onTimeClick={handleTimeClick}
            onRoomClick={handleSelectRoom}
            selectedNicknames={targetNicknames}
            selectedTimeIds={targetTimes.map((t) => t.id)}
            roomUsers={visibleRoomUsers}
          />
          <ChatComposer
            roomName={activeRoomName}
            onSend={sendMessage}
            cooldownMs={cooldownMs}
            targetNicknames={targetNicknames}
            targetTimes={targetTimes}
            onRemoveNickname={handleRemoveNickname}
            onRemoveTime={handleRemoveTime}
            onClearTargets={handleClearTargets}
            onRestoreTargets={handleRestoreTargets}
            actionTarget={actionTarget}
            activeRoom={activeRoom}
            disabled={Boolean(roomBan)}
            disabledReason={
              roomBan &&
              `Вас заблоковано в цій кімнаті${
                roomBan.expiresAt
                  ? ` до ${new Date(roomBan.expiresAt).toLocaleString()}`
                  : " назавжди"
              }`
            }
          />
        </div>
        {privateLogin && <PrivateChatView login={privateLogin} />}
        {section && (
          <SectionView
            tab={tab}
            section={section}
            onColorChange={handleColorChange}
            onTextStyleChange={handleTextStyleChange}
            onStatusChange={handleStatusChange}
          />
        )}
      </div>

      {sidePanelNode}

      <DmToast />

      <LogoutConfirmModal modalId={LOGOUT_MODAL_ID} onConfirm={onLogout} />
      <BlockConfirmModal onBlocked={handleRemoveNickname} />
      <RoleManageModal />
      <KickModal />
      <BanModal />
    </div>
  );
}
