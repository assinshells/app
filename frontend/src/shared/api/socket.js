import { io } from "socket.io-client";
import { AuthSession } from "@shared/lib/authSession.js";
import { refreshAccessToken } from "@shared/api/axios.js";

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
  // WebSocket першим: з кількома інстансами long-polling потребував би
  // "липкого" балансування. Polling лишається запасним варіантом.
  transports: ["websocket", "polling"],
  tryAllTransports: true,
  withCredentials: true,
  auth: (cb) => cb({ token: AuthSession.getAccessToken() }),
});

// Пароль змінено на сервері: перезавантаження приведе на екран входу (або
// відновить сесію, якщо ця вкладка вже має нову refresh-cookie).
chatSocket.on("session:revoked", () => {
  if (!AuthSession.isRotating()) window.location.reload();
});

// Access-токен сокета добігає кінця: оновлюємо без перепідключення.
chatSocket.on("session:expiring", async () => {
  try {
    const token = await refreshAccessToken();
    chatSocket.emit("session:reauth", { token });
  } catch {
    // Сервер сам розірве з'єднання (session:expired) — там і повторимо.
  }
});

// Не встигли (сон пристрою, збій мережі): нова пара і нове підключення.
chatSocket.on("session:expired", async () => {
  try {
    await refreshAccessToken();
    chatSocket.connect();
  } catch (e) {
    if (e.status === 401 || e.status === 403) window.location.reload();
    else retryLater();
  }
});

// Після відмови middleware socket.io-client сам НЕ повторює підключення
// (socket.active === false) — робимо це тут.
const RETRY_MS = 3000;
const retryLater = () => setTimeout(() => chatSocket.connect(), RETRY_MS);

chatSocket.on("connect_error", async (err) => {
  if (chatSocket.active) return; // мережевий збій: клієнт перепідключиться сам
  if (err.message !== "ACCESS_TOKEN_INVALID") {
    retryLater();
    return;
  }
  try {
    await refreshAccessToken();
    chatSocket.connect();
  } catch (e) {
    if (e.status === 401 || e.status === 403) window.location.reload();
    else retryLater();
  }
});
