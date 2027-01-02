import crypto from "node:crypto";
import { authConfig } from "../config/auth.config.js";

/**
 * "Довірений пристрій": підписана позначка, що з цього браузера вже вдало
 * входили. Її власника не зачіпає загальний ліміт невдалих входів на логін,
 * тож перебір з чужих адрес не виганяє власника з акаунта.
 * Зміна пароля (token_version) скасовує всі позначки.
 */
export const createDeviceProvider = (secret = authConfig.jwt.refreshToken.secret) => {
  const sign = (user, nonce) =>
    crypto
      .createHmac("sha256", secret)
      .update(`device:${user.id}:${user.token_version ?? 0}:${nonce}`)
      .digest("base64url");

  return {
    issue(user) {
      const nonce = crypto.randomBytes(16).toString("base64url");
      return `${nonce}.${sign(user, nonce)}`;
    },

    /** @returns {string|null} nonce, якщо позначка справжня і саме цього акаунта. */
    verify(token, user) {
      const [nonce, mac] = String(token ?? "").split(".");
      if (!nonce || !mac) return null;
      const expected = Buffer.from(sign(user, nonce));
      const given = Buffer.from(mac);
      return given.length === expected.length && crypto.timingSafeEqual(given, expected) ? nonce : null;
    },
  };
};

export const DeviceProvider = createDeviceProvider();
