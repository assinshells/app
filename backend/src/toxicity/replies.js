// Репліки бота: мова повідомлення порушника (uk/ru), категорія, номер попередження.
const FIRST = {
  uk: {
    profanity: "Ану не матюкайся", insult: "Ану без образ", bullying: "Дай людині спокій",
    threat: "Погрози тут не проходять", discrimination: "За національність, стать чи орієнтацію тут не чіпляють",
    sexual: "Непристойності тримай при собі", provocation: "Не розпалюй",
  },
  ru: {
    profanity: "Ану не матерись", insult: "Ану без оскорблений", bullying: "Оставь человека в покое",
    threat: "Угрозы тут не прокатывают", discrimination: "За нацию, пол или ориентацию тут не цепляют",
    sexual: "Непристойности держи при себе", provocation: "Не разжигай",
  },
};
const SECOND = {
  uk: "Останнє попередження. Ще раз — і поїдеш у «Бєспрєдєл»",
  ru: "Последнее предупреждение. Ещё раз — и поедешь в «Бєспрєдєл»",
};
const THIRD = { uk: "Я третій раз не повторюю", ru: "Я третий раз не повторяю" };

export const languageOf = (text) => (/[іїєґ]/i.test(text) || !/[ыэъё]/i.test(text) ? "uk" : "ru");

export function botReply({ login, text, category, strike }) {
  const lang = languageOf(text);
  const body =
    strike >= 3 ? THIRD[lang]
    : strike === 2 ? `${FIRST[lang][category]}! ${SECOND[lang]}`
    : FIRST[lang][category];
  // "@login " — той самий формат, що й у повідомлення користувача адресату.
  return `@${login} ${body}${strike === 2 ? "!" : "."}`;
}
