const isSystem = (message) => message.type === "system";

/**
 * Свіжа сторінка історії + те, що вже є на екрані.
 *
 * Якщо вони перетинаються, зберігається все (і довантажені старі сторінки).
 * Якщо ні — між ними могла бути діра, тому з наявного лишаються тільки
 * повідомлення, новіші за історію (живі, що прийшли під час запиту).
 */
export function mergeHistory(current, history, { room, keepSystem = false } = {}) {
  const known = new Set(history.map((m) => m.id));
  const sameRoom = (m) => !room || !m.room || m.room === room;
  const overlap = current.some((m) => known.has(m.id));
  const newest = history.at(-1)?.timestamp ?? 0;

  const extra = current.filter((m) => {
    if (known.has(m.id)) return false;
    if (isSystem(m)) return keepSystem;
    return sameRoom(m) && (overlap || m.timestamp >= newest);
  });
  // sort стабільний: при однаковому часі порядок надходження зберігається.
  return [...history, ...extra].sort((a, b) => a.timestamp - b.timestamp);
}

const newId = () =>
  globalThis.crypto?.randomUUID?.() ??
  `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 12)}`;

/**
 * Id вихідного повідомлення. Поки результат відправки невідомий (тайм-аут),
 * повтор того самого вмісту отримує той самий id, і сервер не створить дубль.
 */
export function createOutbox() {
  const unresolved = new Map();
  return {
    idFor(signature) {
      if (!unresolved.has(signature)) unresolved.set(signature, newId());
      return unresolved.get(signature);
    },
    /** Сервер відповів (успіхом чи відмовою) — id більше не потрібен. */
    settle(signature) {
      unresolved.delete(signature);
    },
  };
}

/** Різниця складу кімнати поверх поточного списку. Повторне застосування безпечне. */
export function applyUserDelta(users, { upsert = [], remove = [] }) {
  const changed = new Map(upsert.map((user) => [user.id, user]));
  const gone = new Set(remove);
  const next = users
    .filter((user) => !gone.has(user.id))
    .map((user) => {
      const fresh = changed.get(user.id);
      changed.delete(user.id);
      return fresh ?? user;
    });
  return [...next, ...changed.values()];
}

export const FEED_LIMIT = 1000;
const FEED_KEEP = 800;

/** Довга вкладка не накопичує стрічку без меж; старе можна догрузити знову. */
export const trimFeed = (messages) =>
  messages.length > FEED_LIMIT ? messages.slice(-FEED_KEEP) : messages;
