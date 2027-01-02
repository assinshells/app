import crypto from "crypto";

const KEYLEN = 64;
const SALT_LENGTH = 16;
// Один із рекомендованих OWASP наборів scrypt: 32 МіБ пам'яті.
const CURRENT = { N: 2 ** 15, r: 8, p: 3 };
const PREFIX = `s2$${CURRENT.N}$${CURRENT.r}$${CURRENT.p}$`;

const derive = (password, salt, { N, r, p } = {}) =>
  new Promise((resolve, reject) => {
    const options = N ? { N, r, p, maxmem: 256 * N * r } : {};
    crypto.scrypt(password, salt, KEYLEN, options, (err, key) => (err ? reject(err) : resolve(key)));
  });

// "s2$N$r$p$salt$hash" — новий формат; "salt:hash" — старий (параметри Node).
function parse(stored) {
  if (stored.startsWith("s2$")) {
    const [, N, r, p, salt, hash] = stored.split("$");
    return { salt, hash, params: { N: Number(N), r: Number(r), p: Number(p) } };
  }
  const [salt, hash, ...rest] = stored.split(":");
  return rest.length ? {} : { salt, hash };
}

export const PasswordProvider = {
  async hash(password) {
    const salt = crypto.randomBytes(SALT_LENGTH).toString("hex");
    const key = await derive(password, salt, CURRENT);
    return `${PREFIX}${salt}$${key.toString("hex")}`;
  },

  async verify(password, stored) {
    const { salt, hash, params } = parse(stored);
    if (!salt || !hash || hash.length !== KEYLEN * 2) return false;
    const candidate = await derive(password, salt, params);
    return crypto.timingSafeEqual(candidate, Buffer.from(hash, "hex"));
  },

  needsRehash(stored) {
    return !stored.startsWith(PREFIX);
  },
};
