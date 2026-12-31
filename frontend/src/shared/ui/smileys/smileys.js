// Смайли чату. Щоб додати новий, покладіть картинку (gif/png/webp) у ./files:
// назва файлу стає кодом (files/f.gif → <f>). Дозволені a-z, 0-9, "_" і "-".
const files = import.meta.glob("./files/*.{gif,png,webp}", {
  eager: true,
  query: "?url",
  import: "default",
});

export const SMILEYS = Object.entries(files).map(([path, src]) => {
  const name = path.slice(path.lastIndexOf("/") + 1, path.lastIndexOf("."));
  return { code: `<${name}>`, src };
});
