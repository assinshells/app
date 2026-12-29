import { tokenize, formsOf, collapse, clean } from "./normalize.js";
import { WORD_RULES, PHRASE_RULES, HOSTILE, PRIORITY, DEFAULT_EXCEPTIONS } from "./dictionaries.js";

const SECOND_PERSON = new Set(["ты", "тй", "ти", "тя", "тебя", "тебе", "тобой", "тобі", "тобою", "вы", "ви", "вас", "вам", "твой", "твоя", "твое", "твій", "твоє", "ваш", "ваша"]);
const SELF = new Set(["я", "сам", "сама"]);
const NEGATION = new Set(["не", "ни", "ні"]);

const phraseText = (value) => tokenize(value).words.map((f) => f[0]).join(" ");

/** Слово або фраза зі словника сервера. "слово*" — збіг за початком. */
function compileEntry(entry) {
  const prefix = entry.endsWith("*");
  const value = phraseText(prefix ? entry.slice(0, -1) : entry);
  if (!value) return null;
  return value.includes(" ")
    ? { phrase: value }
    : { test: (f) => (prefix ? f.startsWith(value) : f === value) };
}

/**
 * @param {string} text
 * @param {object} options
 *   custom: [{word, category}] — заборонені слова сервера/кімнати
 *   allow: [string] — винятки
 *   disabled: [category] — вимкнені в кімнаті
 *   mentions: [login] — учасники кімнати (для визначення адресата)
 *   directed: boolean — є явний адресат (посилання на повідомлення)
 * @returns {{category: string|null, target: string|null, hostile: boolean}}
 */
export function detect(text, { custom = [], allow = [], disabled = [], mentions = [], directed = false } = {}) {
  let source = clean(text);
  const target = mentions.find((login) => {
    const escaped = clean(login).replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    return new RegExp(`(?<![\\p{L}\\p{N}])${escaped}(?![\\p{L}\\p{N}])`, "u").test(source);
  }) ?? null;
  // нік не повинен сам спрацьовувати як порушення
  if (target) source = source.replaceAll(clean(target), " ");

  const exceptions = [...DEFAULT_EXCEPTIONS, ...allow].map(clean);
  for (const phrase of exceptions.filter((e) => e.includes(" "))) source = source.replaceAll(phrase, " ");
  const allowed = new Set(exceptions.flatMap((e) => (e.includes(" ") ? [] : [collapse(e), ...formsOf(e).slice(0, 1)])));
  const permitted = (forms) => !forms.some((f) => allowed.has(f));

  const tokens = tokenize(source);
  const words = tokens.words.filter(permitted);
  const all = [...words, ...tokens.glued.filter(permitted)];
  const line = words.map((f) => f[0]).join(" ");
  const addressed = directed || Boolean(target) || words.some((f) => f.some((x) => SECOND_PERSON.has(x)));

  const found = new Set();
  for (const [category, rules] of Object.entries(WORD_RULES)) {
    all.forEach((forms, i) => {
      if (!forms.some((f) => rules.some((r) => r.test(f)))) return;
      if (category === "insult") {
        const previous = [words[i - 1]?.[0], words[i - 2]?.[0]];
        // "я дурак", "ты не дурак" — не образа
        if (NEGATION.has(previous[0]) || SELF.has(previous[0]) || SELF.has(previous[1])) return;
        // "фильм тупой" — не на адресу людини
        if (!addressed && words.length > 2) return;
      }
      found.add(category);
    });
  }
  for (const [category, rules] of Object.entries(PHRASE_RULES)) {
    if (rules.some((r) => r.test(line))) found.add(category);
  }
  for (const { word, category } of custom) {
    const entry = compileEntry(word);
    if (!entry) continue;
    const hit = entry.phrase
      ? ` ${line} `.includes(` ${entry.phrase} `)
      : all.some((forms) => forms.some(entry.test));
    if (hit) found.add(category);
  }

  const category = PRIORITY.find((c) => found.has(c) && !disabled.includes(c)) ?? null;
  const hostile = HOSTILE.test(line) || ["insult", "threat", "provocation"].includes(category);
  return { category, target, hostile };
}
