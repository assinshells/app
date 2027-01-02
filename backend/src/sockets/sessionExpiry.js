import { TokenProvider, isCurrentVersion } from "../providers/token.provider.js";
import { TokenRepository } from "../repositories/token.repository.js";
import { UserRepository } from "../repositories/user.repository.js";
import { SOCKET_EVENTS } from "../constants/chat.constants.js";
import { onCommand } from "./command.js";

// За скільки до кінця дії токена просимо клієнта надіслати новий.
const MAX_LEAD_MS = 60_000;

/**
 * Сокет живе не довше за свій access-токен. Клієнт продовжує його подією
 * session:reauth без перепідключення (інакше кімната бачила б "вийшов/зайшов").
 */
export function registerSessionExpiry(socket) {
  let warnTimer;
  let killTimer;
  const clear = () => {
    clearTimeout(warnTimer);
    clearTimeout(killTimer);
  };

  const arm = (issuedAt, expiresAt) => {
    clear();
    const left = expiresAt * 1000 - Date.now();
    const lead = Math.min(MAX_LEAD_MS, (expiresAt - issuedAt) * 500);
    warnTimer = setTimeout(
      () => socket.emit(SOCKET_EVENTS.SESSION_EXPIRING),
      Math.max(left - lead, 0),
    );
    killTimer = setTimeout(() => {
      socket.emit(SOCKET_EVENTS.SESSION_EXPIRED);
      socket.disconnect(true);
    }, Math.max(left, 0));
  };

  arm(socket.data.tokenIssuedAt, socket.data.tokenExpiresAt);
  socket.on("disconnect", clear);

  onCommand(socket, SOCKET_EVENTS.SESSION_REAUTH, async (payload, ack) => {
    let token;
    try {
      token = TokenProvider.verifyAccessToken(String(payload?.token ?? ""));
    } catch {
      return ack?.({ success: false });
    }
    const user = await UserRepository.findById(socket.data.userId);
    const valid =
      user &&
      String(token.sub) === String(socket.data.userId) &&
      token.sid === socket.data.sessionId &&
      isCurrentVersion(token, user) &&
      !(await TokenRepository.isSessionRevoked(token.sid));
    if (!valid) return ack?.({ success: false });
    if (socket.connected) arm(token.iat, token.exp);
    ack?.({ success: true });
  });
}
