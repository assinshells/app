import { UserRepository } from "../repositories/user.repository.js";
import { RegistrationSessionRepository } from "../repositories/registrationSession.repository.js";
import { AttemptCounterRepository } from "../repositories/attemptCounter.repository.js";
import { DeviceProvider } from "../providers/device.provider.js";
import { PasswordProvider } from "../providers/password.provider.js";
import { CaptchaProvider } from "../providers/captcha.provider.js";
import { TokenService } from "./token.service.js";
import { authConfig } from "../config/auth.config.js";
import logger from "../config/logger.js";
import {
  AuthenticationException,
  ConflictException,
  RateLimitException,
  RegistrationSessionExpiredException,
} from "../exceptions/auth.exceptions.js";
import {
  AUTH_ERRORS,
  LOGIN_STATUS,
  NEW_USER_DEFAULTS,
} from "../constants/auth.constants.js";
import { validateNewAccountCredentials } from "../validators/auth.validator.js";

/**
 * AuthFlowService — єдиний потік "вхід -> (за потреби) завершення реєстрації".
 *
 *  1. loginOrStartRegistration(login, password)
 *       логін є, пароль вірний   -> видає токени (вхід);
 *       логін є, пароль хибний   -> 401, акаунт/пароль не змінюються;
 *       логіна немає             -> створює тимчасову реєстраційну сесію
 *                                   (БЕЗ запису в users).
 *  2. completeRegistration(sessionId, email, captchaToken)
 *       перевіряє капчу й унікальність, створює користувача, видає токени.
 *
 * Результат кроку 1 визначає лише сервер; клієнт не може його підмінити.
 * Залежності передаються фабрикою — так сервіс тестується без Redis/PG.
 */
export const createAuthFlowService = ({
  users = UserRepository,
  sessions = RegistrationSessionRepository,
  counters = AttemptCounterRepository,
  passwords = PasswordProvider,
  tokens = TokenService,
  captcha = CaptchaProvider,
  devices = DeviceProvider,
  config = authConfig,
  log = logger,
} = {}) => {
  const loginGuard = config.loginGuard;
  const registration = config.registration;

  async function loginOrStartRegistration({
    login,
    password,
    ip,
    previousSessionId,
    deviceToken,
  }) {
    const user = await users.findByLogin(login);

    if (user) {
      // Спроба рахується ДО перевірки пароля, атомарним INCR: паралельні
      // запити не проскакують повз ліміт. Вузький ліміт — на пару логін+IP
      // (чужа адреса не блокує власника), широкий — на логін загалом.
      // Для довіреного пристрою — власний лічильник замість IP та загального.
      const device = devices.verify(deviceToken, user);
      const pairKey = counters.loginFailKey(login, device ? `device:${device}` : ip);
      const allKey = device ? null : counters.loginFailKey(login);
      const tooMany = () => new RateLimitException(AUTH_ERRORS.LOGIN_ATTEMPTS_EXCEEDED);
      if ((await counters.increment(pairKey, loginGuard.windowSeconds)) > loginGuard.maxFailures) {
        throw tooMany();
      }
      if (allKey && (await counters.increment(allKey, loginGuard.windowSeconds)) > loginGuard.maxFailures * 10) {
        throw tooMany();
      }

      const valid = await passwords.verify(password, user.password_hash);
      if (!valid) {
        // Нічого не створюємо, пароль не змінюємо, на реєстрацію не відправляємо.
        throw new AuthenticationException(AUTH_ERRORS.LOGIN_TAKEN_WRONG_PASSWORD);
      }
      await counters.reset(pairKey);
      // Довірений вхід не обнуляє лічильник чужих спроб.
      if (allKey) await counters.reset(allKey);
      // Старий формат хеша оновлюється, поки пароль на руках.
      if (passwords.needsRehash?.(user.password_hash)) {
        await users.rehashPassword(user.id, await passwords.hash(password), user.password_hash);
      }
      const pair = await tokens.issueTokenPair(user.id, user.token_version);
      return {
        status: LOGIN_STATUS.AUTHENTICATED,
        deviceToken: device ? deviceToken : devices.issue(user),
        ...pair,
      };
    }

    // Логіна немає — готуємо реєстрацію. Спершу валідація правил нового
    // акаунта, потім ліміт стартів по IP, і лише тоді дорогий хеш.
    validateNewAccountCredentials({ login, password });
    // Схожий на чийсь нік (інший регістр чи алфавіт) новим акаунтом не стане.
    if (await users.isLoginTaken(login)) {
      throw new ConflictException(AUTH_ERRORS.LOGIN_TAKEN, "LOGIN_TAKEN");
    }

    const startCount = await counters.increment(
      counters.regStartKey(ip),
      registration.startWindowSeconds,
    );
    if (startCount > registration.startMaxPerIp) {
      throw new RateLimitException();
    }

    // Пароль хешується одразу й у чистому вигляді ніде не зберігається.
    const passwordHash = await passwords.hash(password);
    const sessionId = sessions.newId();
    await sessions.create(
      sessionId,
      { login, passwordHash },
      registration.sessionTtlSeconds,
    );

    // Нова спроба замінює попередню незавершену реєстрацію цього браузера.
    if (previousSessionId) await sessions.delete(previousSessionId);

    return {
      status: LOGIN_STATUS.REGISTRATION_REQUIRED,
      registrationSessionId: sessionId,
      expiresInSeconds: registration.sessionTtlSeconds,
    };
  }

  async function getRegistrationSession({ sessionId }) {
    const session = sessionId ? await sessions.get(sessionId) : null;
    if (!session) throw new RegistrationSessionExpiredException();
    return {
      login: session.data.login,
      expiresInSeconds: session.ttlSeconds,
    };
  }

  async function cancelRegistration({ sessionId }) {
    if (sessionId) await sessions.delete(sessionId);
  }

  async function completeRegistration({
    sessionId,
    email,
    captchaToken,
    ip,
    gender = NEW_USER_DEFAULTS.gender,
    color = NEW_USER_DEFAULTS.color,
    bold = NEW_USER_DEFAULTS.bold,
    italic = NEW_USER_DEFAULTS.italic,
  }) {
    const session = sessionId ? await sessions.get(sessionId) : null;
    if (!session) throw new RegistrationSessionExpiredException();

    // Подвійний клік / повторний запит / гонка: лише один запит із цією
    // сесією проходить далі, решта отримують 409 і нічого не створюють.
    if (!(await sessions.acquireLock(sessionId))) {
      throw new ConflictException(
        AUTH_ERRORS.REGISTRATION_IN_PROGRESS,
        "REGISTRATION_IN_PROGRESS",
      );
    }

    try {
      const { login, passwordHash } = session.data;

      await captcha.verify(captchaToken, ip);

      // Повторна перевірка унікальності: логін міг бути зайнятий, поки
      // користувач заповнював форму.
      if (await users.isLoginTaken(login)) {
        await sessions.delete(sessionId);
        throw new ConflictException(AUTH_ERRORS.LOGIN_TAKEN, "LOGIN_TAKEN");
      }
      if (email && (await users.findByEmail(email))) {
        throw new ConflictException(AUTH_ERRORS.EMAIL_TAKEN, "EMAIL_TAKEN");
      }

      // Транзакція всередині репозиторію; UNIQUE-обмеження БД —
      // останній рубіж проти гонки (див. UserRepository.create).
      const created = await users.create({
        login,
        passwordHash,
        email: email ?? null,
        gender,
        color,
        textBold: bold,
        textItalic: italic,
      });

      if (!created) {
        if (await users.isLoginTaken(login)) {
          await sessions.delete(sessionId);
          throw new ConflictException(AUTH_ERRORS.LOGIN_TAKEN, "LOGIN_TAKEN");
        }
        throw new ConflictException(AUTH_ERRORS.EMAIL_TAKEN, "EMAIL_TAKEN");
      }

      // Акаунт створено — сесія більше не потрібна (повторно її
      // використати не можна). Токени видаємо вже після цього.
      await sessions.delete(sessionId);
      log.info(`Зареєстровано нового користувача id=${created.id}`);

      const pair = await tokens.issueTokenPair(created.id);
      return { status: LOGIN_STATUS.AUTHENTICATED, login, deviceToken: devices.issue(created), ...pair };
    } finally {
      await sessions.releaseLock(sessionId).catch(() => {});
    }
  }

  return {
    loginOrStartRegistration,
    getRegistrationSession,
    cancelRegistration,
    completeRegistration,
  };
};

export const AuthFlowService = createAuthFlowService();
