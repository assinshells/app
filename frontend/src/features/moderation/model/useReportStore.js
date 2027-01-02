import { create } from "zustand";

/** target: { type: "message"|"dm"|"photo"|"profile", id?, login?, label } */
export const useReportStore = create((set) => ({
  target: null,
  open: (target) => set({ target }),
  close: () => set({ target: null }),
}));
