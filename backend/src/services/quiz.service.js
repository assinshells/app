import crypto from "node:crypto";
import { MessageRepository } from "../repositories/message.repository.js";
import { UserRepository } from "../repositories/user.repository.js";
import { toMessageDto } from "../dto/message.dto.js";
import { SOCKET_EVENTS } from "../constants/chat.constants.js";
import {
  QUIZ_ROOM,
  QUIZ_BOT_LOGIN,
  QUIZ_COMMANDS,
  QUIZ_POINTS,
  QUIZ_TIMING,
} from "../constants/quiz.constants.js";
import { QUIZ_QUESTIONS } from "../quiz/questions.data.js";
import { getQuizBot } from "./quizBootstrap.service.js";
import { redisClient } from "../config/redis.js";
import logger from "../config/logger.js";

/**
 * QuizService — вікторина в кімнаті QUIZ_ROOM.
 *
 * Одна команда "!викторина" = одне питання. Автоматично нічого не
 * стартує. Після завершення вікторини (хтось відповів АБО вийшов час)
 * діє пауза COOLDOWN (10 хв): у цей час "!викторина" лише повідомляє,
 * скільки лишилось до наступної; поки питання активне — що вікторина
 * вже йде.
 *
 * Стан у Redis (спільний для всіх інстансів backend):
 *   quiz:current   JSON { id, index } — активне питання; TTL = час на
 *                  відповідь (+запас). Створюється через SET NX, тож
 *                  стартувати може лише один інстанс.
 *   quiz:cooldown  існує, поки діє пауза; PTTL = скільки лишилось.
 *   quiz:solved    SET індексів питань, на які вже відповіли.
 *
 * "Закрити" питання (правильна відповідь АБО тайм-аут) може лише той, хто
 * атомарно видалить quiz:current з тим самим id (claim) — тому бали
 * отримує рівно один відповівший, а повідомлення про тайм-аут не
 * дублюється. Тайм-аут рахує локальний таймер інстансу, що стартував
 * питання; якщо цей інстанс упав, питання тихо згасає за TTL Redis (без
 * повідомлення й без паузи) — це свідомо прийнятна деградація.
 * Бали лежать у БД (users.points).
 */
const KEYS = Object.freeze({
  current: "quiz:current",
  cooldown: "quiz:cooldown",
  solved: "quiz:solved",
});
const CURRENT_TTL_GRACE_MS = 5_000;

// Локальні таймери тайм-ауту (id питання -> timeoutId), лише для цього інстансу.
const localTimers = new Map();

// Атомарне "закрити питання": DEL лише якщо id збігається.
const CLAIM_SCRIPT = `
local raw = redis.call('GET', KEYS[1])
if not raw then return 0 end
if cjson.decode(raw).id ~= ARGV[1] then return 0 end
redis.call('DEL', KEYS[1])
return 1
`;

async function getCurrent() {
  const raw = await redisClient.get(KEYS.current);
  return raw ? JSON.parse(raw) : null;
}

async function claimCurrent(id) {
  const res = await redisClient.eval(CLAIM_SCRIPT, { keys: [KEYS.current], arguments: [id] });
  const claimed = Number(res) === 1;
  if (claimed) {
    clearTimeout(localTimers.get(id));
    localTimers.delete(id);
  }
  return claimed;
}

// ---------- допоміжне ----------

/** 1 бал / 2 бали / 5 балів. */
function pluralPoints(n) {
  const mod10 = n % 10;
  const mod100 = n % 100;
  if (mod10 === 1 && mod100 !== 11) return `${n} бал`;
  if (mod10 >= 2 && mod10 <= 4 && (mod100 < 12 || mod100 > 14)) return `${n} бали`;
  return `${n} балів`;
}

function formatDuration(ms) {
  const totalSec = Math.max(1, Math.ceil(ms / 1000));
  if (totalSec < 60) return `${totalSec} с`;
  const min = Math.floor(totalSec / 60);
  const sec = totalSec % 60;
  return sec ? `${min} хв ${sec} с` : `${min} хв`;
}

const DIFFICULTY_LABEL = { easy: "легке", medium: "середнє", hard: "складне" };

/** say — повідомлення від бота: зберігається в історії і розсилається кімнаті. */
async function say(io, text) {
  const bot = getQuizBot();
  if (!bot) return;
  try {
    const created = await MessageRepository.create({
      authorId: bot.id,
      text,
      room: QUIZ_ROOM,
    });
    const dto = toMessageDto({ ...created, author: bot.login, color: bot.color });
    io.to(QUIZ_ROOM).emit(SOCKET_EVENTS.MESSAGE_NEW, dto);
  } catch (err) {
    logger.error(`Вікторина: не вдалося надіслати повідомлення бота: ${err.message}`);
  }
}

/**
 * Питання, на які ще не відповіли. Питання без відповіді в solved не
 * потрапляє — тому може випасти знову. Коли відповіли на все — список
 * починається заново.
 */
async function pickQuestionIndex() {
  const total = QUIZ_QUESTIONS.length;
  let solved = (await redisClient.sMembers(KEYS.solved)).map(Number);
  if (solved.length >= total) {
    await redisClient.del(KEYS.solved);
    solved = [];
  }
  const pool = [];
  for (let i = 0; i < total; i += 1) {
    if (!solved.includes(i)) pool.push(i);
  }
  return pool[Math.floor(Math.random() * pool.length)];
}

const startCooldown = () =>
  redisClient.set(KEYS.cooldown, "1", { PX: QUIZ_TIMING.COOLDOWN_MS });

// ---------- життєвий цикл ----------

async function startQuiz(io) {
  const index = await pickQuestionIndex();
  const question = QUIZ_QUESTIONS[index];
  const points = QUIZ_POINTS[question.d];
  const id = crypto.randomUUID();

  // SET NX — атомарний старт: якщо два інстанси отримали "!викторина"
  // одночасно, питання почне лише один.
  const started = await redisClient.set(
    KEYS.current,
    JSON.stringify({ id, index }),
    { NX: true, PX: QUIZ_TIMING.ANSWER_TIME_MS + CURRENT_TTL_GRACE_MS },
  );
  if (started === null) {
    return say(io, "Вікторина вже йде — відповідайте на поточне питання! 🙂");
  }

  const timer = setTimeout(() => {
    onTimeout(io, id).catch((err) => logger.error(`Вікторина: ${err.message}`));
  }, QUIZ_TIMING.ANSWER_TIME_MS);
  timer.unref();
  localTimers.set(id, timer);

  await say(
    io,
    `❓ Питання на ${pluralPoints(points)} (${DIFFICULTY_LABEL[question.d]}): ${question.q} ` +
      `⏱ Час — ${formatDuration(QUIZ_TIMING.ANSWER_TIME_MS)}. ` +
      `Відповідь — одним повідомленням, точно, з великої літери де треба.`,
  );
}

async function onTimeout(io, id) {
  if (!(await claimCurrent(id))) return; // вже закрито відповіддю
  await startCooldown();

  // Правильну відповідь свідомо НЕ озвучуємо: питання може випасти ще раз.
  await say(
    io,
    `⌛ Ніхто не відповів на питання. Наступна вікторина — через ${formatDuration(QUIZ_TIMING.COOLDOWN_MS)}.`,
  );
}

async function onCorrectAnswer(io, { userId, login, current }) {
  // Атомарний claim ДО нарахування: якщо двоє відповіли майже одночасно
  // (навіть на різних інстансах), бали отримає лише той, хто закрив питання.
  if (!(await claimCurrent(current.id))) return;

  const question = QUIZ_QUESTIONS[current.index];
  await redisClient.sAdd(KEYS.solved, String(current.index));
  await startCooldown();

  const points = QUIZ_POINTS[question.d];
  let total = null;
  try {
    total = await UserRepository.addPoints(userId, points);
  } catch (err) {
    logger.error(`Вікторина: не вдалося нарахувати бали користувачу ${userId}: ${err.message}`);
  }

  await say(
    io,
    `🎉 Ура! ${login} відповів(-ла) вірно і отримує ${pluralPoints(points)}!` +
      (total !== null ? ` Всього балів: ${total}.` : "") +
      ` Наступна вікторина — через ${formatDuration(QUIZ_TIMING.COOLDOWN_MS)}.`,
  );
}

async function handleStartCommand(io) {
  if (await getCurrent()) {
    return say(io, "Вікторина вже йде — відповідайте на поточне питання! 🙂");
  }

  const left = await redisClient.pTTL(KEYS.cooldown);
  if (left > 0) {
    return say(io, `До наступної вікторини залишилось ${formatDuration(left)}.`);
  }

  return startQuiz(io);
}

// ---------- вхідна точка ----------

export const QuizService = {
  /**
   * handleMessage — викликається з chat.socket.js ПІСЛЯ того, як звичайне
   * повідомлення користувача вже розіслано кімнаті (тому відповідь
   * користувача в стрічці йде раніше за реакцію бота). Не кидає винятків.
   */
  async handleMessage(io, { room, userId, login, text }) {
    try {
      if (room !== QUIZ_ROOM || login === QUIZ_BOT_LOGIN) return;

      // Відповідь порівнюється з ТОЧНИМ текстом (без нормалізації).
      // Команди нижче — нечутливі до регістру.
      const answer = String(text ?? "").trim();
      if (!answer) return;

      const command = answer.toLowerCase();

      if (command === QUIZ_COMMANDS.START || command === QUIZ_COMMANDS.START_UA) {
        return handleStartCommand(io);
      }

      if (QUIZ_COMMANDS.POINTS.includes(command)) {
        const points = await UserRepository.getPoints(userId);
        return say(io, `${login}, у вас ${pluralPoints(points)}.`);
      }

      if (command === QUIZ_COMMANDS.TOP) {
        const top = await UserRepository.topByPoints(5, QUIZ_BOT_LOGIN);
        if (top.length === 0) return say(io, "Рейтинг поки порожній — перемагайте у вікторині!");
        const medals = ["🥇", "🥈", "🥉", "4.", "5."];
        const lines = top.map((u, i) => `${medals[i]} ${u.login} — ${u.points}`);
        return say(io, `🏆 Топ вікторини: ${lines.join("; ")}`);
      }

      const current = await getCurrent();
      if (current && QUIZ_QUESTIONS[current.index]?.answers.includes(answer)) {
        await onCorrectAnswer(io, { userId, login, current });
      }
    } catch (err) {
      logger.error(`Вікторина: помилка обробки повідомлення: ${err.message}`);
    }
  },
};
