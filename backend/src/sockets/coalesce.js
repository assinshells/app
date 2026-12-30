/**
 * coalesce — не частіше за один виклик на intervalMs. Перший виклик іде
 * одразу; усі, що прийшли під час нього та паузи, зливаються в один
 * наступний, який читає вже актуальний стан. Жодна зміна не губиться.
 *
 * send не повинен відхиляти проміс. Проміс trigger() завершується після
 * негайної відправки, а для відкладених — одразу.
 */
export function coalesce(send, intervalMs) {
  let busy = false;
  let dirty = false;

  async function trigger() {
    if (busy) {
      dirty = true;
      return;
    }
    busy = true;
    await send();
    const timer = setTimeout(() => {
      busy = false;
      if (dirty) {
        dirty = false;
        trigger();
      }
    }, intervalMs);
    timer.unref?.();
  }

  return trigger;
}
