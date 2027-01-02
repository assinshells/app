import test from "node:test";
import assert from "node:assert/strict";
import sharp from "sharp";
import { ImageProcessor } from "../src/providers/imageProcessor.js";

const canvas = (width, height) =>
  sharp({ create: { width, height, channels: 3, background: "#369" } });
const meta = (image) => sharp(image.data).metadata();
const rejects = (data, code) =>
  assert.rejects(ImageProcessor.sanitize({ data }), (err) => err.code === code);

test("метадані й дописані байти не доживають до сховища, орієнтація зберігається", async () => {
  const source = await canvas(40, 20)
    .withExif({ IFD0: { Copyright: "SECRET-MARK" } })
    .withMetadata({ orientation: 6 })
    .jpeg()
    .toBuffer();
  assert.ok(source.includes("SECRET-MARK"));

  const out = await ImageProcessor.sanitize({ data: Buffer.concat([source, Buffer.from("<script>TAIL")]) });
  const info = await meta(out);
  assert.equal(out.mime, "image/webp");
  assert.deepEqual([info.format, info.width, info.height, info.exif], ["webp", 20, 40, undefined]);
  assert.equal(out.data.includes("SECRET-MARK") || out.data.includes("TAIL"), false);
});

test("велика картинка зменшується, мініатюра робиться з неї", async () => {
  const out = await ImageProcessor.sanitize({ data: await canvas(3200, 1000).png().toBuffer() });
  assert.deepEqual([(await meta(out)).width, (await meta(out)).height], [1600, 500]);
  const thumb = await meta(await ImageProcessor.thumbnail(out, 256 * 1024));
  assert.deepEqual([thumb.width, thumb.height], [512, 160]);
});

test("не картинка і «бомба» за пікселями відхиляються", async () => {
  await rejects(Buffer.from([0xff, 0xd8, 0xff, 0xe0, 1, 2, 3, 4]), "IMAGE_INVALID_TYPE");
  await rejects(await canvas(6000, 6000).png().toBuffer(), "IMAGE_TOO_LARGE");
});

test("черга обробки не губить і не зависає при багатьох запитах", async () => {
  const data = await canvas(200, 200).png().toBuffer();
  const results = await Promise.allSettled(
    Array.from({ length: 12 }, (_, i) => ImageProcessor.sanitize({ data: i % 3 ? data : Buffer.from("bad") })),
  );
  assert.equal(results.filter((r) => r.status === "fulfilled").length, 8);
});
