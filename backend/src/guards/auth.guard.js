import { TokenRepository } from "../repositories/token.repository.js";
import { UserRepository } from "../repositories/user.repository.js";
import { TokenProvider, isCurrentVersion } from "../providers/token.provider.js";
import { AccessTokenInvalidException } from "../exceptions/auth.exceptions.js";

/**
 * authGuard — Express middleware.
 * Очікує заголовок `Authorization: Bearer <accessToken>`, перевіряє
 * підпис/термін дії JWT і версію сесії в БД (зміна пароля відкликає токени) і передає userId у req.
 */
export const authGuard = async (req, _res, next) => {
  const header = req.headers.authorization;
  const token = header?.startsWith("Bearer ") ? header.slice(7) : null;

  if (!token) return next(new AccessTokenInvalidException());

  let payload;
  try {
    payload = TokenProvider.verifyAccessToken(token);
  } catch {
    return next(new AccessTokenInvalidException());
  }

  try {
    const user = await UserRepository.findById(payload.sub);
    if (
      !user ||
      !isCurrentVersion(payload, user) ||
      (await TokenRepository.isSessionRevoked(payload.sid))
    ) {
      return next(new AccessTokenInvalidException());
    }
    req.userId = payload.sub;
    req.sessionId = payload.sid;
    next();
  } catch (err) {
    next(err);
  }
};
