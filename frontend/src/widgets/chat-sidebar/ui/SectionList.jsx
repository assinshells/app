import { ChevronRight } from "lucide-react";

import { useSidebarStore } from "@shared/lib/sidebarStore.js";

/** SectionList — пункти галереї чи налаштувань у сайдбарі. */
export function SectionList({ items, storeKey, badges = {} }) {
  const active = useSidebarStore((state) => state[storeKey]);
  const openSection = useSidebarStore((state) => state.openSection);

  return items.map(({ id, label, icon: Icon }) => (
    <button
      key={id}
      type="button"
      className={`app-sidebar-theme-btn app-sidebar-section${id === active ? " is-active" : ""}`}
      aria-current={id === active ? "true" : undefined}
      onClick={() => openSection(storeKey, id)}
    >
      <Icon size={18} />
      <span>{label}</span>
      {badges[id] > 0 && (
        <span className="badge bg-(--ui-danger) ms-auto">{badges[id] > 99 ? "99+" : badges[id]}</span>
      )}
      <ChevronRight size={16} className={badges[id] > 0 ? "" : "ms-auto"} />
    </button>
  ));
}
