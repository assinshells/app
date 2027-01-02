import { socketAuthGuard } from "../guards/socketAuth.guard.js";
import { registerChatSocket } from "./chat.socket.js";
import { registerDmSocket } from "./dm.socket.js";
import { registerBlockSocket } from "./block.socket.js";
import { registerFriendSocket } from "./friend.socket.js";
import { registerModerationSocket } from "./moderation.socket.js";
import { singleSessionGuard, confirmSession } from "./singleSession.js";
import { connectionLimit } from "./command.js";
import { registerSessionExpiry } from "./sessionExpiry.js";
import { sessionChannel } from "./revokeSessions.js";
import { TokenRepository } from "../repositories/token.repository.js";
import { UserRepository } from "../repositories/user.repository.js";
import logger from "../config/logger.js";
import { ipConnectionLimit } from "./ipLimit.js";
import { env } from "../config/env.js";

export function initSockets(io, { trustProxy }) {
  io.use(ipConnectionLimit({ trust: trustProxy, burst: env.socketConnectPerIp }));
  io.use(socketAuthGuard);
  io.use(connectionLimit());
  // ПІСЛЯ авторизації (потрібен socket.data.userId) і ДО події
  // "connection": старі сокети цього акаунта витісняються раніше, ніж
  // новий встигне зробити room:join.
  io.use(singleSessionGuard(io));

  io.on("connection", (socket) => {
    logger.debug(`Сокет підключено: user=${socket.data.userId} login=${socket.data.login}`);

    registerChatSocket(io, socket);
    registerDmSocket(io, socket);
    // Реєструється ПІСЛЯ registerDmSocket: спирається на те, що сокет
    // уже вступив у власний персональний канал (socket.join(dmChannel(...))
    // виконується всередині registerDmSocket), а не дублює це вступ сам.
    registerBlockSocket(io, socket);
    // Той самий принцип, той самий персональний канал — див.
    // friend.socket.js.
    registerFriendSocket(io, socket);
    registerModerationSocket(io, socket);
    registerSessionExpiry(socket);

    const { sessionId } = socket.data;
    if (sessionId) {
      socket.join(sessionChannel(sessionId));
      // Logout міг статися між handshake і вступом у канал сесії.
      TokenRepository.isSessionRevoked(sessionId)
        .then((revoked) => revoked && socket.disconnect(true))
        .catch((err) => logger.warn(`Перевірка сесії: ${err.message}`));
    }

    confirmSession(socket).catch((err) => logger.warn(`Перевірка єдиної сесії: ${err.message}`));

    // Пароль могли змінити між handshake і вступом у персональний канал:
    // тоді відкликання цей сокет ще не бачило.
    UserRepository.findById(socket.data.userId)
      .then((user) => {
        if (user?.token_version !== socket.data.tokenVersion) socket.disconnect(true);
      })
      .catch((err) => logger.warn(`Перевірка версії сесії: ${err.message}`));

    socket.on("disconnect", (reason) => {
      logger.debug(`Сокет відключено: user=${socket.data.userId} reason=${reason}`);
    });
  });
}
