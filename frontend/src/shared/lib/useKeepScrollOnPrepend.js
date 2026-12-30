import { useLayoutEffect, useRef } from "react";

/**
 * Коли зверху з'являються старіші повідомлення, читач лишається на тому
 * самому місці. Рядки повинні мати data-message-id, а контейнер —
 * overflow-anchor: none (інакше браузер зсуне прокрутку вдруге).
 */
export function useKeepScrollOnPrepend(rootRef, firstId) {
  const saved = useRef({ id: null, top: 0 });

  useLayoutEffect(() => {
    const scroller = rootRef.current?.closest(".simplebar-content-wrapper");
    const row = (id) => rootRef.current?.querySelector(`[data-message-id="${id}"]`);
    const { id, top } = saved.current;

    if (scroller && id !== null && id !== firstId) {
      const previousFirst = row(id);
      if (previousFirst) scroller.scrollTop += previousFirst.offsetTop - top;
    }
    saved.current = { id: firstId, top: row(firstId)?.offsetTop ?? 0 };
  });
}
