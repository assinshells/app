// Правила для НОВИХ паролів (реєстрація, скидання, зміна). Вхід зі старим
// паролем вони не обмежують.
export const MIN_PASSWORD_LENGTH = 10;
export const MAX_PASSWORD_LENGTH = 128;

const COMMON = new Set([
  "1234567890", "0123456789", "123456789a", "1234512345", "qwertyuiop", "qwerty12345",
  "qwerty123456", "password123", "password1234", "1q2w3e4r5t", "1qaz2wsx3edc", "йцукенгшщз",
]);

/** Повертає причину відмови або null. */
export function passwordProblem(password, login = "") {
  if (typeof password !== "string" || password.length < MIN_PASSWORD_LENGTH) {
    return `пароль має містити щонайменше ${MIN_PASSWORD_LENGTH} символів`;
  }
  if (password.length > MAX_PASSWORD_LENGTH) {
    return `пароль має бути не довшим за ${MAX_PASSWORD_LENGTH} символів`;
  }
  const lower = password.toLowerCase();
  if (COMMON.has(lower) || new Set(lower).size === 1) return "цей пароль надто поширений";
  const name = login.toLowerCase();
  if (name && lower.replace(/[0-9!._-]+$/, "") === name) return "пароль не повинен повторювати нікнейм";
  return null;
}
