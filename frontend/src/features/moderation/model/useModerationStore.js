import { create } from "zustand";
import { chatSocket } from "@shared/api/socket.js";
import { ROOMS_BY_ID } from "@features/chat/constants/rooms.constants.js";

const time = (ms) =>
  new Date(ms).toLocaleTimeString("uk-UA", { hour: "2-digit", minute: "2-digit" });

let expiry;

export const useModerationStore = create((set, get) => ({
  locks: { confinedUntil: null, rooms: [] },
  notice: null,
  setLocks: (locks) => {
    if (!locks) return;
    clearTimeout(expiry);
    set({ locks });
    const left = locks.confinedUntil - Date.now();
    // Після закінчення терміну замки та повідомлення зникають самі.
    if (left > 0) {
      expiry = setTimeout(
        () => set({ locks: { ...get().locks, confinedUntil: null }, notice: null }),
        left,
      );
    }
  },
  showBlocked: ({ room, permanent, until }) => {
    const parts = [`Кімната «${ROOMS_BY_ID[room]?.name ?? room}» для вас закрита.`];
    if (until > Date.now()) {
      const min = Math.ceil((until - Date.now()) / 60_000);
      parts.push(`Ви у «Бєспрєдєлі» ще ${min} хв (до ${time(until)}).`);
    }
    if (permanent) parts.push("Доступ закрито, доки адмін не зніме обмеження.");
    set({ notice: parts.join(" ") });
  },
  dismiss: () => set({ notice: null }),
  send: (event, payload) =>
    chatSocket.emit(event, payload, (r) => set({ notice: r?.message ?? null })),
}));
