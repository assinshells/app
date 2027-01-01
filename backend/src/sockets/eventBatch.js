/**
 * eventBatch — збирає входи, переходи й виходи за коротке вікно в одну подію.
 *
 * Окрема черга на кожну трійку (хто бачить, подія, кімната з тексту): переходи
 * в різні кімнати не змішуються. Черги лежать у Redis, тож групуються й події
 * з різних інстансів backend. Вікно відраховується від ПЕРШОЇ події в черзі
 * і не продовжується.
 */
export const BATCH_WINDOW_MS = 2000;

const batchKey = (scope, event, room) => `eventbatch:${scope}:${event}:${room}`;

export function createEventBatch({ redis, emit, rooms, windowMs = BATCH_WINDOW_MS, onError = () => {} }) {
  /** Атомарно забирає чергу, тож кожна подія надсилається рівно один раз. */
  async function flush(scope, event, room) {
    const key = batchKey(scope, event, room);
    const [raw] = await redis.multi().lRange(key, 0, -1).del(key).exec();
    if (!raw?.length) return;

    const byLogin = new Map();
    for (const json of raw) {
      const user = JSON.parse(json);
      byLogin.set(user.login, user);
    }
    emit(scope, { event, room, users: [...byLogin.values()] });
  }

  /**
   * Якщо цей нік уже чекає в ІНШІЙ черзі тієї ж кімнати, вона надсилається
   * одразу: "вийшов" не повинен з'явитися раніше за "зайшов", і навпаки.
   */
  async function flushEarlier(scope, event, room, login) {
    const others = [
      ["join", scope],
      ["leave", scope],
      ...rooms.map((target) => ["switch", target]),
    ].filter(([e, r]) => e !== event || r !== room);

    for (const [e, r] of others) {
      const raw = await redis.lRange(batchKey(scope, e, r), 0, -1);
      if (raw.some((json) => JSON.parse(json).login === login)) await flush(scope, e, r);
    }
  }

  return {
    async add(scope, { event, room, user }) {
      await flushEarlier(scope, event, room, user.login);

      const key = batchKey(scope, event, room);
      const [length] = await redis
        .multi()
        .rPush(key, JSON.stringify(user))
        // Страховка: якщо інстанс впав до flush, черга не лишиться назавжди.
        .pExpire(key, windowMs * 3, "NX")
        .exec();

      // Таймер ставить лише той, хто відкрив чергу.
      if (Number(length) === 1) {
        setTimeout(() => flush(scope, event, room).catch(onError), windowMs);
      }
    },
  };
}
