/** Тексти підказок під полем вводу за кодом помилки з ack сервера. */
const MESSAGES = Object.freeze({
  IMAGE_INVALID_TYPE: "Дозволені лише зображення JPEG, PNG або WebP.",
  IMAGE_TOO_LARGE: "Зображення завелике (максимум 1 МБ).",
  MESSAGE_VALIDATION_FAILED: "Повідомлення порожнє або занадто довге.",
});

export const describeSendError = (code) => MESSAGES[code] ?? null;
