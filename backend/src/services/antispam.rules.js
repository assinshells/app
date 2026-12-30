// Чисті правила антиспаму (без Redis).
const list = (v) => (v ?? "").split(",").map((s) => s.trim().toLowerCase()).filter(Boolean);

export const LIMITS = Object.freeze({
  COOLDOWN_MS: 700,
  RATE: { count: 5, ms: 5_000 },
  BURST: { count: 15, ms: 60_000 },
  VOLUME: { chars: 900, ms: 10_000 },
  DUPLICATE_MS: 60_000,
  SIMILARITY: 0.8,
  COPY: { users: 3, ms: 60_000, minLength: 20 },
  MAX_LINKS: 2,
  STRIKES: { count: 5, ms: 60_000, muteMs: 60_000 },
});

export const LINK_CONFIG = {
  blacklist: list(process.env.LINK_BLACKLIST),
  // порожній whitelist = дозволено все, крім забороненого
  whitelist: list(process.env.LINK_WHITELIST),
  protected: ["google.com", "facebook.com", "telegram.org", "instagram.com", "paypal.com",
    "privat24.ua", "monobank.ua", "diia.gov.ua", ...list(process.env.LINK_PROTECTED)],
};

const HOMOGLYPHS = { a: "а", c: "с", e: "е", o: "о", p: "р", x: "х", y: "у", k: "к" };

export function normalize(text) {
  let s = text.normalize("NFKC").toLowerCase().replace(/ё/g, "е");
  // латинські двійники всередині кириличних слів
  s = s.replace(/[\p{L}]+/gu, (w) =>
    /\p{Script=Cyrillic}/u.test(w) ? w.replace(/[aceopxyk]/g, (c) => HOMOGLYPHS[c]) : w);
  const clean = s.replace(/[^\p{L}\p{N}]+/gu, " ").replace(/(\p{L})\1+/gu, "$1").trim();
  return clean || s.trim(); // лише емодзі чи знаки
}

const trigrams = (s) => new Set(Array.from({ length: s.length - 2 }, (_, i) => s.slice(i, i + 3)));

export function isSimilar(a, b) {
  if (a === b) return true;
  if (Math.min(a.length, b.length) < 12) return false;
  const x = trigrams(a);
  const y = trigrams(b);
  const common = [...x].filter((g) => y.has(g)).length;
  return common / (x.size + y.size - common) >= LIMITS.SIMILARITY;
}

// MinHash + LSH: тексти зі схожістю від SIMILARITY майже напевно мають хоча б
// одну спільну корзину, тому порівнювати треба не всі повідомлення, а лише сусідів.
// 12 смуг по 4 значення: при схожості 0.8 знаходиться ~99.8% пар, однакові — завжди.
const BANDS = 12;
const ROWS = 4;
// Параметри сталі, щоб усі інстанси рахували однаково.
const SEEDS = Array.from({ length: BANDS * ROWS }, (_, i) => [
  (Math.imul(i + 1, 0x9e3779b1) | 1) >>> 0,
  Math.imul(i + 7, 0x85ebca6b) >>> 0,
]);

// FNV-1a
const hash = (s) => {
  let h = 0x811c9dc5;
  for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 0x01000193);
  return h >>> 0;
};

const mix = (h) => {
  h = Math.imul(h ^ (h >>> 16), 0x7feb352d);
  h = Math.imul(h ^ (h >>> 15), 0x846ca68b);
  return (h ^ (h >>> 16)) >>> 0;
};

/** Назви корзин для нормалізованого тексту (щонайменше 3 символи). */
export function similarityBands(norm) {
  const min = new Array(SEEDS.length).fill(0xffffffff);
  for (const gram of trigrams(norm)) {
    const h = hash(gram);
    for (let i = 0; i < SEEDS.length; i++) {
      const value = mix((Math.imul(h, SEEDS[i][0]) + SEEDS[i][1]) >>> 0);
      if (value < min[i]) min[i] = value;
    }
  }
  return Array.from({ length: BANDS }, (_, b) => `${b}:${hash(min.slice(b * ROWS, (b + 1) * ROWS).join(",")).toString(36)}`);
}

const LINK_RE = /(?:https?:\/\/[^\s<>"]+|(?<![\p{L}\p{N}@.-])(?:(?:[\p{L}\p{N}-]+\.)+(?:com|net|org|info|biz|io|me|ru|ua|by|kz|xyz|top|site|online|shop|club|link|click|app|dev|gg|cc|tk|ly|укр|рф)|(?:\d{1,3}\.){3}\d{1,3})(?![\p{L}\p{N}-])(?:[/?#:][^\s<>"]*)?)/giu;

const within = (host, domains) => domains.some((d) => host === d || host.endsWith(`.${d}`));
const skeleton = (h) => h.replace(/0/g, "o").replace(/1/g, "l").replace(/rn/g, "m").replace(/vv/g, "w").replace(/-/g, "");

// відстань редагування не більше 1
function near(a, b) {
  if (Math.abs(a.length - b.length) > 1) return false;
  let i = 0;
  while (i < a.length && a[i] === b[i]) i++;
  return a.slice(i + 1) === b.slice(i + 1) || a.slice(i) === b.slice(i + 1) || a.slice(i + 1) === b.slice(i);
}

/** Повертає код порушення або null. */
export function checkLinks(text, config = LINK_CONFIG) {
  const links = text.normalize("NFKC").match(LINK_RE) ?? [];
  if (links.length > LIMITS.MAX_LINKS) return "TOO_MANY_LINKS";

  for (const link of links) {
    let url;
    try {
      url = new URL(/^https?:\/\//i.test(link) ? link : `http://${link}`);
    } catch {
      return "LINK_BLOCKED";
    }
    const host = url.hostname.replace(/\.$/, "").replace(/^www\./, "");
    if (within(host, config.blacklist)) return "LINK_BLOCKED";
    if (within(host, config.protected)) {
      if (url.username) return "LINK_PHISHING";
    } else {
      const raw = link.replace(/^https?:\/\//i, "").split(/[/?#]/)[0];
      const mixed = raw.split(/[.-]/).some((p) => /\p{Script=Latin}/u.test(p) && /\p{Script=Cyrillic}/u.test(p));
      const lookalike = config.protected.some((d) => near(skeleton(host), skeleton(d)));
      if (url.username || mixed || lookalike) return "LINK_PHISHING";
      if (config.whitelist.length && !within(host, config.whitelist)) return "LINK_NOT_ALLOWED";
    }
  }
  return null;
}
