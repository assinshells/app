// Сервер не довіряє клієнтській нормалізації: прямий запит у сокет обходить UI.
export const normalizeText = (value) =>
  String(value ?? "")
    .replace(/[\r\n\u2028\u2029]+/g, " ")
    .trim();

/** Лише унікальні числові ID, не більше max. */
export const normalizeRefs = (value, max) =>
  Array.isArray(value)
    ? [...new Set(value.map(String).filter((id) => /^\d{1,18}$/.test(id)))].slice(0, max)
    : [];
