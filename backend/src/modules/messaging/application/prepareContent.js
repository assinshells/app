import { ImageProvider } from "../../../providers/image.provider.js";
import { normalizeText } from "../domain/text.js";

/**
 * Перевіряє вміст повідомлення (текст і/або картинка). Картинка без тексту —
 * не помилка. invalid(message) повертає виняток потрібного каналу.
 */
export function prepareContent({ text, image }, { maxLength, errors, invalid }) {
  const normalized = normalizeText(text);
  const attachment = ImageProvider.normalize(image);
  if (!normalized && !attachment) throw invalid(errors.MESSAGE_EMPTY);
  if (normalized.length > maxLength) throw invalid(errors.MESSAGE_TOO_LONG);
  return { text: normalized, image: attachment };
}
