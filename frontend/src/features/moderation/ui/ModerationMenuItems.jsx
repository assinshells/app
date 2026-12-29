import { useCurrentUserStore } from "@shared/lib/currentUserStore.js";
import { useModerationStore } from "../model/useModerationStore.js";

/** Пункти меню дій з ніком для модераторів і адмінів (права перевіряє сервер). */
export function ModerationMenuItems({ login, onDone }) {
  const role = useCurrentUserStore((s) => s.role);
  const send = useModerationStore((s) => s.send);
  const isAdmin = role === "admin" || role === "superadmin";
  if (!isAdmin && role !== "moderator") return null;

  const item = (label, event, extra) => (
    <button
      type="button"
      className="dropdown-item"
      onClick={(e) => {
        e.stopPropagation();
        send(event, { login, ...extra });
        onDone();
      }}
    >
      {label}
    </button>
  );

  return (
    <>
      <div className="dropdown-divider" />
      {item("Бан (10 хв)", "mod:ban")}
      {isAdmin && item("+Бан (закрити кімнату)", "mod:ban", { permanent: true })}
      {item("Зняти обмеження", "mod:unban")}
      {isAdmin && item("Зробити модератором", "mod:role", { role: "moderator" })}
      {role === "superadmin" && item("Зробити адміном", "mod:role", { role: "admin" })}
      {isAdmin && item("Забрати роль", "mod:role", { role: "user" })}
    </>
  );
}
