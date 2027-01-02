// Команди адміна в чаті. У стрічку не публікуються, відповідь бачить лише автор.
import { ToxicityRepository } from "../repositories/toxicity.repository.js";
import { ModActionRepository } from "../repositories/modAction.repository.js";
import { UserRepository } from "../repositories/user.repository.js";
import { Toxicity } from "../services/toxicity.js";
import { ModBot } from "../services/modBot.service.js";
import { CATEGORIES } from "../toxicity/dictionaries.js";
import { SOCKET_EVENTS } from "../constants/chat.constants.js";
import { canPermaBan } from "../modules/moderation/domain/moderationPolicy.js";

const COMMAND = /^!(?:фільтр|фильтр)(?=\s|$)/i;
const HELP =
  "!фільтр додати <категорія> <слово|фраза> [тут] · !фільтр виняток <слово|фраза> [тут] · " +
  "!фільтр прибрати <слово|фраза> [тут] · !фільтр список · !фільтр кімната <категорія> вкл|викл · " +
  `!фільтр бот <ім'я>. Категорії: ${Object.values(CATEGORIES).join(", ")}.`;

/** Повертає true, якщо це команда фільтра (повідомлення далі не йде). */
export async function handleFilterCommand(socket, { room, text }) {
  if (typeof text !== "string" || !COMMAND.test(text.trim())) return false;

  const reply = (message) =>
    socket.emit(SOCKET_EVENTS.MESSAGE_NEW, {
      id: `filter-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      author: "Фільтр", text: message, timestamp: Date.now(), room,
      refs: [], image: null, color: "brown", isBot: true,
    });

  const actor = await UserRepository.findById(socket.data.userId);
  // rank admin+: canPermaBan проти звичайного користувача
  if (!canPermaBan(actor?.role, "user")) {
    reply("Команди фільтра доступні лише адміністраторам.");
    return true;
  }

  const args = text.trim().replace(COMMAND, "").trim().split(/\s+/);
  const action = (args.shift() ?? "").toLowerCase();
  const here = args.at(-1)?.toLowerCase() === "тут";
  if (here) args.pop();
  const scope = here ? room : "";
  const where = here ? "у цій кімнаті" : "на сервері";
  const categoryOf = (name) =>
    Object.entries(CATEGORIES).find(([key, label]) => key === name || label === name)?.[0];
  // назва може складатися з двох слів ("сексуальний контент")
  const takeCategory = () => {
    for (const size of [2, 1]) {
      const found = categoryOf(args.slice(0, size).join(" ").toLowerCase());
      if (found) {
        args.splice(0, size);
        return found;
      }
    }
    return null;
  };

  if (action === "список") {
    const { words } = await Toxicity.data();
    const list = words
      .filter((w) => w.room === "" || w.room === room)
      .map((w) => `${w.word} (${w.allow ? "виняток" : CATEGORIES[w.category]}${w.room ? ", кімната" : ""})`);
    reply(list.join("; ") || "Власні словники порожні.");
  } else if (action === "додати" || action === "виняток") {
    const allow = action === "виняток";
    const category = allow ? "profanity" : takeCategory();
    const word = args.join(" ").toLowerCase();
    if (!category || !word || word.length > 100) return reply(HELP), true;
    await ToxicityRepository.saveWord({ room: scope, word, category, allow });
    reply(`${allow ? "Виняток" : "Слово"} «${word}» додано ${where}.`);
  } else if (action === "прибрати") {
    const removed = await ToxicityRepository.removeWord(scope, args.join(" ").toLowerCase());
    reply(removed ? `Прибрано ${where}.` : `Такого запису немає ${where}.`);
  } else if (action === "кімната") {
    const category = takeCategory();
    const state = args[0]?.toLowerCase();
    if (!category || !["вкл", "викл"].includes(state)) return reply(HELP), true;
    await ToxicityRepository.setRule(room, category, state === "вкл");
    reply(`Фільтр «${CATEGORIES[category]}» у цій кімнаті: ${state}.`);
  } else if (action === "бот") {
    const name = args.join("_");
    if (!/^[\p{L}\p{N}_-]{2,32}$/u.test(name)) return reply("Ім'я: 2–32 букви, цифри, _ або -."), true;
    reply((await ModBot.rename(name)) ? `Тепер смотрящий — ${name}.` : "Це ім'я вже зайняте.");
  } else {
    reply(HELP);
  }
  if (["додати", "виняток", "прибрати", "кімната", "бот"].includes(action)) {
    await ModActionRepository.add({ actorId: actor.id, action: "filter", details: { command: text.trim(), room } });
  }
  Toxicity.invalidate();
  return true;
}
