// Нікнейми, які неможливо сплутати. Чисті функції: без Express, Redis і SQL.

// Кириличні літери, що в нижньому регістрі виглядають як латинські.
const CONFUSABLES = { а: "a", е: "e", о: "o", р: "p", с: "c", х: "x", у: "y", і: "i", ѕ: "s", ј: "j", ԛ: "q", ԝ: "w", к: "k" };

/** Ключ унікальності: однаковий у ніків, які читаються однаково. */
export const loginKey = (login) =>
  String(login)
    .normalize("NFKC")
    .replace(/[\p{Cf}\p{Default_Ignorable_Code_Point}]/gu, "")
    .toLowerCase()
    .replace(/’/g, "'")
    .replace(/\s+/g, " ")
    .trim()
    .replace(/./gu, (ch) => CONFUSABLES[ch] ?? ch);

const RESERVED = new Set(
  ["superadmin", "admin", "administrator", "moderator", "system", "фільтр", "фильтр", "адмін", "админ", "модератор"].map(loginKey),
);

const ALLOWED = /^[\p{Script=Latin}\p{Script=Cyrillic}0-9_.'’ -]+$/u;

/** Повертає причину відмови для НОВОГО нікнейма або null. */
export function newLoginProblem(login) {
  if (login.normalize("NFKC") !== login || !ALLOWED.test(login) || /\s{2}/.test(login)) {
    return "нікнейм може містити лише латинські чи кириличні літери, цифри, пробіл і _ . - '";
  }
  const words = login.split(/[0-9_. -]+/);
  if (words.some((w) => /\p{Script=Latin}/u.test(w) && /\p{Script=Cyrillic}/u.test(w))) {
    return "в одному слові нікнейма не можна змішувати латиницю й кирилицю";
  }
  if (RESERVED.has(loginKey(login))) return "цей нікнейм зарезервовано";
  return null;
}
