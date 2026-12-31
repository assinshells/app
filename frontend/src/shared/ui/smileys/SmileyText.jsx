import { SMILEYS, limitSmileys } from "./smileys.js";

const SOURCES = new Map(SMILEYS.map(({ code, src }) => [code, src]));

/** SmileyText — текст, у якому відомі коди замінено на картинки. */
export function SmileyText({ text = "" }) {
  return limitSmileys(text).split(/(<[a-z0-9_-]+>)/g).map((part, index) =>
    SOURCES.has(part) ? (
      <img key={index} className="smiley" src={SOURCES.get(part)} alt={part} title={part} />
    ) : (
      part
    ),
  );
}
