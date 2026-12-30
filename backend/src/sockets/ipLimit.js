import proxyaddr from "proxy-addr";
import ipaddr from "ipaddr.js";
import logger from "../config/logger.js";
import { commandLimiter } from "./command.js";

/** IPv6 — за префіксом /64: одному абоненту зазвичай належить увесь /64. */
export function ipBucket(address) {
  if (!ipaddr.isValid(address)) return "unknown";
  const ip = ipaddr.process(address); // ::ffff:a.b.c.d -> a.b.c.d
  return ip.kind() === "ipv4" ? ip.toString() : ip.parts.slice(0, 4).map((p) => p.toString(16)).join(":");
}

/**
 * io.use: ліміт нових підключень з однієї адреси, ДО перевірки токена й БД.
 * trust — та сама функція довіри проксі, що й у Express (app "trust proxy fn").
 */
export const ipConnectionLimit = ({ trust, burst, limiter = commandLimiter }) => async (socket, next) => {
  if (!burst) return next();
  try {
    const ip = ipBucket(proxyaddr(socket.request, trust));
    // Повне відновлення відра — за 50 с.
    const allowed = await limiter.allow(`ip:${ip}:connect`, { burst, refill: burst / 50 });
    next(allowed ? undefined : new Error("RATE_LIMITED"));
  } catch (err) {
    logger.warn(`ipConnectionLimit: ${err.message}`);
    next(new Error("SERVER_UNAVAILABLE"));
  }
};
