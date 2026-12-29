// Нормалізація тексту проти обходу фільтра: заміни символами, трансліт,
// латинські двійники, розділення букв, повтори. Чисті функції, без БД.

const SYMBOLS_CYR = { "@": "а", $: "с", "0": "о", "3": "з", "4": "ч", "6": "б", "1": "і", "!": "і", "€": "е" };
const SYMBOLS_LAT = { "@": "a", $: "s", "0": "o", "3": "e", "4": "ch", "6": "b", "1": "i", "!": "i", "€": "e" };
const LOOKALIKES = { a: "а", b: "в", c: "с", e: "е", h: "н", i: "і", k: "к", m: "м", n: "п", o: "о", p: "р", r: "г", t: "т", u: "и", x: "х", y: "у" };
const TRANSLIT = [
  ["shch", "щ"], ["sch", "щ"], ["zh", "ж"], ["kh", "х"], ["ch", "ч"], ["sh", "ш"], ["ts", "ц"],
  ["ya", "я"], ["yu", "ю"], ["yo", "е"], ["ye", "е"], ["yi", "ї"],
  ["a", "а"], ["b", "б"], ["c", "ц"], ["d", "д"], ["e", "е"], ["f", "ф"], ["g", "г"], ["h", "х"], ["i", "и"],
  ["j", "й"], ["k", "к"], ["l", "л"], ["m", "м"], ["n", "н"], ["o", "о"], ["p", "п"], ["q", "к"], ["r", "р"],
  ["s", "с"], ["t", "т"], ["u", "у"], ["v", "в"], ["w", "в"], ["x", "х"], ["y", "й"], ["z", "з"],
];
const VOWELS = [..."аеиіоуюяєї"];
const MASK = /[*#%•?]/g;
const SEPARATORS = /[.\-_,/\\|+~:;=^]+/;
const EDGES = /^[\s.,!?:;()[\]{}"«»„“”\-—–…]+|[\s.,!?:;()[\]{}"«»„“”\-—–…]+$/g;

export const collapse = (w) => w.replace(/(\p{L})\1+/gu, "$1");

export function clean(text) {
  return String(text ?? "")
    .normalize("NFKC")
    .toLowerCase()
    .replace(/\p{Cf}/gu, "")
    .normalize("NFC")
    .replace(/\p{M}/gu, "")
    .replace(/ё/g, "е")
    .replace(/(?<=\p{L})['’ʼ`](?=\p{L})/gu, "");
}

function transliterate(word, y) {
  let out = "";
  for (let i = 0; i < word.length; ) {
    const [from, to] = TRANSLIT.find(([f]) => word.startsWith(f, i)) ?? [word[i], word[i]];
    out += from === "y" ? y : to;
    i += from.length;
  }
  return out;
}

// "х*й" -> усі голосні на місці маски (не більше двох масок і від двох букв)
function unmask(word) {
  const trimmed = word.replace(/^[*#%•?]+|[*#%•?]+$/g, "");
  const masks = trimmed.match(MASK)?.length ?? 0;
  if (!masks) return [trimmed];
  const bare = trimmed.replace(MASK, "");
  if (masks > 2 || bare.length < 2) return [bare];
  let forms = [trimmed];
  for (let i = 0; i < masks; i++) forms = forms.flatMap((f) => VOWELS.map((v) => f.replace(/[*#%•?]/, v)));
  return [bare, ...forms];
}

/** Усі варіанти прочитання одного слова; перший — основний. */
export function formsOf(token) {
  if (!/\p{L}/u.test(token)) return [];
  const cyrillic = /\p{Script=Cyrillic}/u.test(token);
  const table = cyrillic ? SYMBOLS_CYR : SYMBOLS_LAT;
  const word = token.replace(/[@$013461!€]/g, (c) => table[c] ?? c);
  const variants = cyrillic
    ? [word.replace(/[a-z]/g, (c) => LOOKALIKES[c] ?? c)]
    : [
        transliterate(word, "й"),
        transliterate(word, "ы"),
        // "xyu", "xyй": латиницю читають за зовнішнім виглядом
        transliterate(word.replace(/x/g, "х").replace(/y/g, "у").replace(/u/g, "и"), "у"),
        word,
      ];
  const forms = variants.flatMap(unmask).map((f) => collapse(f.replace(/[^\p{L}]/gu, "")));
  return [...new Set(forms.filter(Boolean))];
}

/**
 * words — слова по порядку (для контексту і фраз);
 * glued — склеєні з "х у й" / "пи зда" варіанти.
 */
export function tokenize(text) {
  const chunks = clean(text)
    .split(/\s+/)
    .flatMap((chunk) => {
      const trimmed = chunk.replace(EDGES, "");
      if (!trimmed) return [];
      const parts = trimmed.split(SEPARATORS).filter(Boolean);
      // "х.у.й" склеюємо, "привет.пока" — два слова
      return parts.every((p) => p.length <= 2) ? [parts.join("")] : parts;
    });

  const words = chunks.map(formsOf).filter((f) => f.length);
  const glued = [];
  const short = (c) => c && c.length <= 2 && /[\p{L}@$0-9*#]/u.test(c);
  for (let i = 0; i < chunks.length; i++) {
    if (!short(chunks[i]) || short(chunks[i - 1])) continue;
    let end = i;
    while (short(chunks[end])) end++;
    if (end - i < 2) continue;
    for (const to of [end, end + 1]) {
      const joined = chunks.slice(i, to).join("");
      if (joined.length >= 3 && joined.length <= 20) glued.push(formsOf(joined));
    }
  }
  return { words, glued };
}
