import { UserRepository } from "../repositories/user.repository.js";
import { TokenService } from "./token.service.js";
import { AuthFlowService } from "./authFlow.service.js";
import { OtpService } from "./otp.service.js";
import { PasswordProvider } from "../providers/password.provider.js";
import { EmailAdapter } from "../adapters/email.adapter.js";
import logger from "../config/logger.js";
import {
  NotFoundException,
  AuthorizationException,
  ValidationException,
  OtpInvalidException,
  OtpExpiredException,
  RateLimitException,
} from "../exceptions/auth.exceptions.js";
import { AUTH_ERRORS } from "../constants/auth.constants.js";
import { canReviewPhotos } from "../constants/gallery.constants.js";

export const AuthService = {
  // Вхід і реєстрація — один потік (див. services/authFlow.service.js):
  // login() або входить, або починає тимчасову реєстраційну сесію;
  // register() завершує її ("В чат") і одразу авторизує користувача.
  login: (dto) => AuthFlowService.loginOrStartRegistration(dto),
  register: (dto) => AuthFlowService.completeRegistration(dto),
  getRegistrationSession: (dto) => AuthFlowService.getRegistrationSession(dto),
  cancelRegistration: (dto) => AuthFlowService.cancelRegistration(dto),

  async forgotPassword({ email }) {
    const user = await UserRepository.findByEmail(email);
    if (!user) return { success: true };

    const otp = await OtpService.generateOtp(user.id);
    // Без await і без помилки клієнту: ні вміст, ні час відповіді не
    // повинні показувати, чи існує акаунт.
    if (otp) {
      EmailAdapter.sendOtp(email, otp).catch((err) =>
        logger.error(`Не вдалося надіслати OTP: ${err.message}`),
      );
    }
    return { success: true };
  },

  async verifyOtp({ email, otpCode }) {
    const user = await UserRepository.findByEmail(email);
    // Одна відповідь для невідомої адреси, хибного і простроченого коду.
    if (!user) throw new OtpInvalidException();

    try {
      await OtpService.validateOtp(user.id, otpCode);
    } catch (err) {
      if (err instanceof OtpExpiredException) throw new OtpInvalidException();
      throw err;
    }

    const verifiedToken = await OtpService.createVerifiedToken(user.id);
    return { verifiedToken };
  },

  async resetPassword({ verifiedToken, password }) {
    const userId = await OtpService.consumeVerifiedToken(verifiedToken);
    if (!userId)
      throw new AuthorizationException(AUTH_ERRORS.RESET_TOKEN_INVALID);

    const passwordHash = await PasswordProvider.hash(password);
    await UserRepository.updatePassword(userId, passwordHash);
    return { userId };
  },

  /**
   * requestPasswordChange — крок 1 зміни пароля з налаштувань
   * (Безпека → Змінити пароль): надсилає OTP на email ПОТОЧНОГО
   * користувача (береться з БД за userId із access-токена, а не з тіла
   * запиту). Без email змінити пароль неможливо.
   */
  async requestPasswordChange({ userId }) {
    const user = await UserRepository.findById(userId);
    if (!user) throw new NotFoundException();
    if (!user.email)
      throw new ValidationException(AUTH_ERRORS.PASSWORD_CHANGE_EMAIL_REQUIRED);

    const otp = await OtpService.generateOtp(user.id);
    if (!otp) throw new RateLimitException();
    await EmailAdapter.sendOtp(user.email, otp);
    return { success: true };
  },

  /**
   * confirmPasswordChange — крок 2: перевіряє OTP (з тим самим лімітом
   * спроб, що й у відновленні пароля) і записує новий пароль.
   */
  async confirmPasswordChange({ userId, otpCode, password }) {
    await OtpService.validateOtp(userId, otpCode);

    const passwordHash = await PasswordProvider.hash(password);
    const version = await UserRepository.updatePassword(userId, passwordHash);
    // Поточний пристрій лишається в акаунті з новою парою токенів.
    return TokenService.issueTokenPair(userId, version);
  },

  async refreshTokens({ refreshToken }) {
    return TokenService.rotateRefreshToken(refreshToken);
  },

  async logout({ refreshToken, sessionId }) {
    const cookieSid = await TokenService.revokeRefreshToken(refreshToken);
    const sessionIds = [...new Set([sessionId, cookieSid].filter(Boolean))];
    for (const sid of sessionIds) await TokenService.revokeSession(sid);
    return { success: true, sessionIds };
  },
  async updateGender({ userId, gender }) {
    const updated = await UserRepository.updateGender(userId, gender);
    if (!updated) throw new NotFoundException();
    return { success: true, gender: updated.gender };
  },
  async updateColor({ userId, color }) {
    const updated = await UserRepository.updateColor(userId, color);
    if (!updated) throw new NotFoundException();
    return { success: true, color: updated.color };
  },
  async updateTextStyle({ userId, bold, italic }) {
    const updated = await UserRepository.updateTextStyle(userId, { bold, italic });
    if (!updated) throw new NotFoundException();
    return { success: true, bold: updated.text_bold, italic: updated.text_italic };
  },
  async updateStatus({ userId, status }) {
    const updated = await UserRepository.updateStatus(userId, status);
    if (!updated) throw new NotFoundException();
    return { success: true, status: updated.status };
  },

  /**
   * updateEmail — точкове редагування email з аккордеона "Personal
   * Info" (ChatLeftSidebar, таб "Налаштування"). Попередня перевірка
   * через findByEmail дає людяне повідомлення в звичайному випадку;
   * UNIQUE-обмеження users_email_key у БД лишається останнім рубежем
   * на випадок гонки двох одночасних запитів з однаковим email.
   */
  async updateCity({ userId, city }) {
    const updated = await UserRepository.updateCity(userId, city);
    if (!updated) throw new NotFoundException();
    return { success: true, city: updated.city };
  },

  async updateDisplayName({ userId, displayName }) {
    const updated = await UserRepository.updateDisplayName(userId, displayName);
    if (!updated) throw new NotFoundException();
    return { success: true, displayName: updated.display_name };
  },

  async updateAbout({ userId, about }) {
    const updated = await UserRepository.updateAbout(userId, about);
    if (!updated) throw new NotFoundException();
    return { success: true, about: updated.about };
  },

  async updateMaritalStatus({ userId, maritalStatus }) {
    const updated = await UserRepository.updateMaritalStatus(userId, maritalStatus);
    if (!updated) throw new NotFoundException();
    return { success: true, maritalStatus: updated.marital_status };
  },

  /** getMe — профіль поточного користувача (викликається після login/refresh). */
  async getMe({ userId }) {
    const user = await UserRepository.findById(userId);
    if (!user) throw new NotFoundException();

    return {
      user: {
        id: user.id,
        login: user.login,
        email: user.email,
        gender: user.gender,
        color: user.color,
        bold: user.text_bold,
        italic: user.text_italic,
        status: user.status,
        city: user.city,
        displayName: user.display_name,
        about: user.about,
        maritalStatus: user.marital_status,
        role: user.role,
        canReviewPhotos: canReviewPhotos(user),
      },
    };
  },

  /**
   * getPublicProfile — публічна частина профілю будь-якого користувача
   * за логіном (панель "Профіль" з меню дій біля ніка). Навмисно без
   * email, ролі та інших службових полів.
   */
  async getPublicProfile({ login }) {
    const user = await UserRepository.findByLogin(login);
    if (!user) throw new NotFoundException();

    return {
      profile: {
        login: user.login,
        color: user.color,
        status: user.status,
        gender: user.gender,
        displayName: user.display_name,
        about: user.about,
        city: user.city,
        maritalStatus: user.marital_status,
      },
    };
  },
};
