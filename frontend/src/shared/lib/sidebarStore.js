import { create } from "zustand";

/**
 * useSidebarStore — стан лівого сайдбара. tab обирається іконками рейки;
 * mobileOpen діє лише на телефоні (< 992px), де сайдбар висувний.
 */
export const SIDEBAR_TABS = Object.freeze({
  ROOMS: "rooms",
  USERS: "users",
  PRIVATE: "private",
});

export const useSidebarStore = create((set) => ({
  tab: SIDEBAR_TABS.ROOMS,
  mobileOpen: false,

  // Повторний тап по активній іконці ховає висувний сайдбар.
  selectTab: (tab) =>
    set((state) => ({ tab, mobileOpen: !(state.mobileOpen && state.tab === tab) })),
  closeMobile: () => set({ mobileOpen: false }),
}));
