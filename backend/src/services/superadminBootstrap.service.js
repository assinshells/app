import { env, DEFAULT_SUPERADMIN_PASSWORD } from "../config/env.js";
import { UserRepository } from "../repositories/user.repository.js";
import { PasswordProvider } from "../providers/password.provider.js";
import { ROLE_VALUES, GENDER_VALUES } from "../constants/auth.constants.js";
import logger from "../config/logger.js";

/**
 * ensureSuperadmin — створює акаунт SUPERADMIN_LOGIN, якщо його ще немає.
 *
 *  - Уже наявний акаунт НІКОЛИ не підвищується: інакше той, хто раніше
 *    зайняв цей нік, отримав би всі права. Роль видається явно:
 *    node src/db/grantSuperadmin.cli.js <login>
 *  - Пароль наявного акаунта не перезаписується, з одним винятком: у
 *    production пароль суперадміна, що досі дорівнює значенню з репозиторію,
 *    замінюється на SUPERADMIN_PASSWORD і всі його сесії відкликаються.
 */
export async function ensureSuperadmin() {
  const { login, password, email } = env.superadmin;
  const existing = await UserRepository.findByLogin(login);

  if (!existing) {
    const created = await UserRepository.create({
      login,
      passwordHash: await PasswordProvider.hash(password),
      email,
      gender: GENDER_VALUES.MALE,
      role: ROLE_VALUES.SUPERADMIN,
      system: true,
    });
    // null — інший інстанс створив акаунт першим.
    if (created) logger.info(`Заведено дефолтного суперадміна "${login}"`);
    return;
  }

  if (existing.role !== ROLE_VALUES.SUPERADMIN) {
    logger.warn(`Нік "${login}" зайнятий звичайним акаунтом — роль superadmin не видається`);
    return;
  }

  if (env.isProduction && (await PasswordProvider.verify(DEFAULT_SUPERADMIN_PASSWORD, existing.password_hash))) {
    await UserRepository.updatePassword(existing.id, await PasswordProvider.hash(password));
    logger.warn(`Пароль суперадміна "${login}" був типовим і замінений на SUPERADMIN_PASSWORD`);
  }
}
