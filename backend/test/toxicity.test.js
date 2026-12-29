import { test } from "node:test";
import assert from "node:assert/strict";
import { detect } from "../src/toxicity/detector.js";
import { botReply } from "../src/toxicity/replies.js";

const category = (text, options) => detect(text, options).category;

test("мат: заміни, трансліт, пробіли, повтори, ru + uk", () => {
  for (const t of ["бля", "х*й", "x у й", "х у й", "ху й", "х.у.й", "п_и_з_д_е_ц", "пи3дец", "п@дла иди на хуй",
    "сукаааа", "cyкa", "blyat", "pizdec", "nahui", "xyu", "ebat", "уебок", "піздєць", "йобаний"]) {
    assert.equal(category(t), "profanity", t);
  }
});

test("звичайні слова не чіпаються", () => {
  for (const t of ["небо голубое", "себе купил", "Херсон", "застрахуй машину", "сукно", "мудрый человек", "хлеб и ребята",
    "учеба", "мандарины", "страхует", "психую", "оскорблять", "на ebay", "колебания", "рубля", "корабля", "бляха-муха",
    "о себе", "хулиган", "по ту сторону", "привіт усім", "hello how are you"]) {
    assert.equal(category(t), null, t);
  }
});

test("контекст образ і загроз", () => {
  for (const t of ["ты дебил", "ti durak", "дебил", "Петя, ты тупой"]) {
    assert.equal(category(t, { mentions: ["Петя"] }), "insult", t);
  }
  for (const t of ["я дурак", "ты не дурак", "фильм тупой и скучный", "убью время"]) assert.equal(category(t), null, t);
  for (const t of ["я тебя убью", "тебе конец", "вб'ю тебе"]) assert.equal(category(t), "threat", t);
  assert.equal(category("все бабы дуры"), "discrimination");
  assert.equal(category("покажи сиськи"), "sexual");
  assert.equal(category("вы все тут идиоты"), "insult");
});

test("словники сервера, винятки, вимкнені категорії", () => {
  assert.equal(category("купи крипту", { custom: [{ word: "крипт*", category: "provocation" }] }), "provocation");
  assert.equal(category("сука", { allow: ["сука"] }), null);
  assert.equal(category("бля", { disabled: ["profanity"] }), null);
});

test("бот відповідає залежно від порушення та номера", () => {
  const reply = (strike, category = "profanity") => botReply({ login: "vasya", text: "бля", category, strike, botName: "Безхатько" });
  assert.equal(reply(1), "vasya, ану не матюкайся. (с) Безхатько");
  assert.match(reply(2, "threat"), /погрози.*Останнє попередження/);
  assert.match(reply(3), /третій раз не повторюю/);
});
