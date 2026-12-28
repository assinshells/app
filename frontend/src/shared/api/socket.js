import { io } from "socket.io-client";
import { AuthSession } from "@shared/lib/authSession.js";

// Порожньо = той самий origin. Шлях у URL Socket.IO означав би namespace,
// тому VITE_API_URL тут не використовується.
const socketUrl = import.meta.env.VITE_SOCKET_URL || undefined;

// autoConnect: false — з'єднання піднімається явно (див. useChatSocket),
// коли вже точно є дійсний accessToken.
// auth як функція, а не статичний об'єкт: socket.io-client викликає
// її заново на КОЖНУ (пере)спробу підключення, тому після silent
// refresh (див. shared/api/axios.js) реконект понесе актуальний токен,
// а не застарілий з моменту створення сокета.
export const chatSocket = io(socketUrl, {
  autoConnect: false,
  withCredentials: true,
  auth: (cb) => cb({ token: AuthSession.getAccessToken() }),
});

// Пароль змінено на сервері: перезавантаження приведе на екран входу (або
// відновить сесію, якщо ця вкладка вже має нову refresh-cookie).
chatSocket.on("session:revoked", () => {
  if (!AuthSession.isRotating()) window.location.reload();
});
