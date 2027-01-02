import sharp from "sharp";
import { IMAGE_ERRORS, IMAGE_LIMITS } from "../constants/chat.constants.js";
import { ImageValidationException } from "../exceptions/chat.exceptions.js";

/**
 * Усе, що прийшло від клієнта, декодується й кодується заново: у БД
 * потрапляє лише результат кодувальника — без EXIF/GPS, дописаних байтів і
 * з обмеженими розмірами в пікселях.
 */
const MAX_INPUT_PIXELS = 24_000_000;
const MAX_SIDE = 1600; // як у frontend/src/shared/lib/image.js
const QUALITY_STEPS = [82, 70, 55];
const THUMB_SHORT_SIDE = 256;
const THUMB_MAX_SIDE = 512;
// Декодована картинка займає десятки мегабайтів: обробляємо по дві.
const MAX_PARALLEL = 2;

sharp.cache(false);

let active = 0;
const waiting = [];

async function withSlot(task) {
  if (active >= MAX_PARALLEL) await new Promise((resolve) => waiting.push(resolve));
  else active += 1;
  try {
    return await task();
  } finally {
    // Слот переходить наступному в черзі без зміни лічильника.
    const next = waiting.shift();
    if (next) next();
    else active -= 1;
  }
}

const open = (data) =>
  sharp(data, { limitInputPixels: MAX_INPUT_PIXELS, failOn: "error" }).autoOrient();

const toImage = (data) => ({ data, mime: "image/webp", size: data.length });

async function encode(data, resize, maxBytes) {
  try {
    for (const quality of QUALITY_STEPS) {
      const out = await open(data)
        .resize({ ...resize, fit: "inside", withoutEnlargement: true })
        .webp({ quality })
        .toBuffer();
      if (out.length <= maxBytes) return toImage(out);
    }
  } catch (err) {
    if (/pixel limit/i.test(err.message)) {
      throw new ImageValidationException("IMAGE_TOO_LARGE", IMAGE_ERRORS.TOO_LARGE);
    }
    throw new ImageValidationException("IMAGE_INVALID_TYPE", IMAGE_ERRORS.INVALID_TYPE);
  }
  throw new ImageValidationException("IMAGE_TOO_LARGE", IMAGE_ERRORS.TOO_LARGE);
}

export const ImageProcessor = {
  /** @param {{data: Buffer}} image — результат ImageProvider.normalize. */
  sanitize({ data }) {
    return withSlot(() => encode(data, { width: MAX_SIDE, height: MAX_SIDE }, IMAGE_LIMITS.MAX_BYTES));
  },

  /** Мініатюра з уже перекодованого фото: коротка сторона 256, довга не більше 512. */
  thumbnail({ data }, maxBytes) {
    return withSlot(async () => {
      const { width, height } = await sharp(data).metadata();
      const scale = Math.min(1, THUMB_SHORT_SIDE / Math.min(width, height), THUMB_MAX_SIDE / Math.max(width, height));
      return encode(data, { width: Math.max(1, Math.round(width * scale)), height: Math.max(1, Math.round(height * scale)) }, maxBytes);
    });
  },
};
