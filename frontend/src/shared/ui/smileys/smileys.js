// Смайли чату. Щоб додати новий, покладіть картинку (gif/png/webp) у ./files:
// назва файлу стає кодом (files/f.gif → <f>). Дозволені a-z, 0-9, "_" і "-".
const files = import.meta.glob("./files/*.{gif,png,webp}", {
  eager: true,
  query: "?url",
  import: "default",
});

// Спочатку названі смайли, потім числові — за зростанням.
export const SMILEYS = Object.entries(files)
  .sort(([a], [b]) => a.localeCompare(b, "en", { numeric: true }))
  .sort(([a], [b]) => /\/\d+\./.test(a) - /\/\d+\./.test(b))
  .map(([path, src]) => {
    const name = path.slice(path.lastIndexOf("/") + 1, path.lastIndexOf("."));
    return { code: `<${name}>`, src };
  });

// Більше смайлів в одному повідомленні не відправляється і не показується.
export const MAX_SMILEYS_PER_MESSAGE = 10;

const CODES = new Set(SMILEYS.map(({ code }) => code));

/** limitSmileys — прибирає з тексту всі смайли понад ліміт. */
export function limitSmileys(text = "") {
  let count = 0;
  return text.replace(/<[a-z0-9_-]+>/g, (code) =>
    !CODES.has(code) || ++count <= MAX_SMILEYS_PER_MESSAGE ? code : "",
  );
}
