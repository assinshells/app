import { profanityFilter } from "./profanity.filter.js";
import { capsFilter } from "./caps.filter.js";
import { spamFilter } from "./spam.filter.js";
import { moderationConfig } from "../config/moderation.config.js";
import { redisClient } from "../config/redis.js";
import logger from "../config/logger.js";
import {
  ProfanityException,
  CapsLockException,
  SpamException,
  MutedException,
} from "../exceptions/chat.exceptions.js";

/**
 * Стан автомодератора за userId лежить у Redis (ключ mod:state:{userId},
 * JSON), а не в пам'яті процесу: мут і лічильник порушень мають бути
 * спільними для всіх інстансів backend і переживати рестарт. Ключ — userId,
 * не socket.id, тому реконект/F5 не скидає мут.
 *
 *   violations — {ts}[] порушень (мат/капс/спам) за останнє вікно;
 *   recent     — {text, ts}[] останніх повідомлень, потрібен spam.filter.js;
 *   muteUntil  — unix ms, до якого всі повідомлення відхиляються.
 *
 * TTL ключа — найдовший з інтервалів, що мають значення (вікно порушень,
 * вікно дублів, тривалість мута), тож записи не накопичуються.
 *
 * Модель узгодженості: читання-зміна-запис без блокування. Один акаунт —
 * одна активна сесія (singleSession), тому змагання за один ключ можливе
 * лише між майже одночасними повідомленнями; наслідок — у гіршому разі
 * одне пропущене порушення в лічильнику. Fail-open: при збої Redis
 * повідомлення проходить без автомодерації (інші перевірки лишаються).
 */
const STATE_TTL_MS =
  Math.max(
    moderationConfig.mute.violationWindowMs,
    moderationConfig.spam.duplicateWindowMs,
    moderationConfig.mute.muteDurationMs,
  ) + 1_000;

const stateKey = (userId) => `mod:state:${userId}`;
const emptyState = () => ({ violations: [], recent: [], muteUntil: 0 });

function pruneOld(list, windowMs, now) {
  return list.filter((item) => now - item.ts < windowMs);
}

/**
 * registerViolation — фіксує порушення і, якщо їх накопичилося
 * moderationConfig.mute.violationsThreshold за вікно, вмикає мут і
 * обнуляє лічильник (щоб після мута відлік почався заново).
 */
function registerViolation(state, now) {
  state.violations = pruneOld(state.violations, moderationConfig.mute.violationWindowMs, now);
  state.violations.push({ ts: now });

  if (state.violations.length >= moderationConfig.mute.violationsThreshold) {
    state.muteUntil = now + moderationConfig.mute.muteDurationMs;
    state.violations = [];
  }
}

export function createModerationService(redis = redisClient) {
  async function loadState(userId) {
    try {
      const raw = await redis.get(stateKey(userId));
      return raw ? { ...emptyState(), ...JSON.parse(raw) } : emptyState();
    } catch (err) {
      logger.warn(`Автомодератор: не вдалося прочитати стан user=${userId}: ${err.message}`);
      return emptyState();
    }
  }

  async function saveState(userId, state) {
    try {
      await redis.set(stateKey(userId), JSON.stringify(state), { PX: STATE_TTL_MS });
    } catch (err) {
      logger.warn(`Автомодератор: не вдалося зберегти стан user=${userId}: ${err.message}`);
    }
  }

  return {
    /**
     * assertNotMuted — кидає MutedException, якщо користувач під мутом.
     * Викликається ДО перевірок вмісту: замученому потрібен лише час, що
     * залишився.
     */
    async assertNotMuted(userId) {
      const state = await loadState(userId);
      const now = Date.now();
      if (state.muteUntil > now) {
        throw new MutedException(state.muteUntil - now);
      }
    },

    /**
     * check — фільтри від "дешевого" до складнішого: мат -> капс -> спам.
     * При першому спрацюванні фіксує порушення (може ввімкнути мут) і
     * кидає виняток. Якщо повідомлення чисте — додається в recent
     * (ОБОВ'ЯЗКОВИЙ побічний ефект для виявлення повторів).
     */
    async check({ userId, text }) {
      const state = await loadState(userId);
      const now = Date.now();

      if (state.muteUntil > now) {
        throw new MutedException(state.muteUntil - now);
      }

      const fail = async (exception) => {
        registerViolation(state, now);
        await saveState(userId, state);
        throw exception;
      };

      if (profanityFilter.isProfane(text)) return fail(new ProfanityException());
      if (capsFilter.isShouting(text)) return fail(new CapsLockException());

      const spamResult = spamFilter.check(state, text, now);
      if (spamResult.isSpam) return fail(new SpamException(spamResult.reason));

      state.recent.push({ text, ts: now });
      state.recent = pruneOld(state.recent, moderationConfig.spam.duplicateWindowMs, now);
      await saveState(userId, state);
    },

    /** forget — очищає стан користувача (точка розширення для "зняти мут", тестів). */
    async forget(userId) {
      try {
        await redis.del(stateKey(userId));
      } catch (err) {
        logger.warn(`Автомодератор: не вдалося очистити стан user=${userId}: ${err.message}`);
      }
    },
  };
}

export const ModerationService = createModerationService();
