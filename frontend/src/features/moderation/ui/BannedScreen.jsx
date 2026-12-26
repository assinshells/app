/**
 * BannedScreen — показується ЗАМІСТЬ усього чату, коли поточний
 * користувач має активний ГЛОБАЛЬНИЙ бан (room-специфічні бани лише
 * блокують composer у конкретній кімнаті — див. useChatSocket.roomBan
 * і ChatLayout). Джерело даних —
 * banInfo з useChatSocket: або з connect_error (бан уже діяв до
 * спроби підключення), або з живої події moderation:banned (бан видали
 * просто зараз, поки людина була онлайн).
 */
export function BannedScreen({ banInfo, onLogout }) {
  const expiresLabel = banInfo?.expiresAt
    ? new Date(banInfo.expiresAt).toLocaleString()
    : "безстроково";

  return (
    <div className="flex items-center justify-center h-screen text-center p-6">
      <div>
        <h4 className="mb-4">Доступ до чату обмежено</h4>
        <p className="text-(--ui-secondary-color) mb-1">Термін: {expiresLabel}</p>
        {banInfo?.reason && (
          <p className="text-(--ui-secondary-color) mb-4">Причина: {banInfo.reason}</p>
        )}
        {onLogout && (
          <button
            type="button"
            className="btn btn-outline-secondary font-bold mt-2"
            onClick={onLogout}
          >
            Вийти з акаунту
          </button>
        )}
      </div>
    </div>
  );
}
