import logger from "../config/logger.js";

/**
 * safeOn — socket.on для async-обробників: жодна помилка не стає
 * unhandledRejection (вона зупиняє весь процес), клієнт отримує загальну
 * відповідь без внутрішніх деталей.
 */
export function safeOn(socket, event, handler, errorEvent) {
  socket.on(event, async (payload, ack) => {
    try {
      await handler(payload, ack);
    } catch (err) {
      logger.error(`${event}: ${err.message}`, { stack: err.stack });
      const result = {
        success: false,
        code: "INTERNAL_ERROR",
        message: "Внутрішня помилка сервера",
      };
      if (typeof ack === "function") ack(result);
      else if (errorEvent) socket.emit(errorEvent, result);
    }
  });
}
