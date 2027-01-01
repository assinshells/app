import { create } from "zustand";
import { fetchGalleryActivity, fetchGalleryOwners } from "@shared/api/gallery.api.js";

/**
 * useGalleryActivityStore — непрочитані коментарі (бейджі), логіни, що мають
 * фото в галереї (іконка фотоапарата), і запит "показати фото користувача".
 */
export const useGalleryActivityStore = create((set) => ({
  unread: 0,
  owners: new Set(),
  ownerRequest: null,

  setUnread: (unread) => set({ unread }),
  showOwner: (ownerRequest) => set({ ownerRequest }),

  refreshUnread: () =>
    fetchGalleryActivity().then(({ unread }) => set({ unread })).catch(() => {}),
  refreshOwners: () =>
    fetchGalleryOwners().then(({ logins }) => set({ owners: new Set(logins) })).catch(() => {}),
}));
