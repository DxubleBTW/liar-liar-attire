/**
 * Draws the product pictures we send to a try-on engine, once, into assets/garments.
 * A new picture has a new hash, so every try-on already paid for would be bought again. Only run this on purpose.
 * Usage: npm run build:garments
 */
import { mkdir } from "node:fs/promises";
import path from "node:path";
import sharp from "sharp";
import { productPhoto } from "@/catalog/photo";
import { PRODUCTS, productRaster } from "@/catalog/products";
import { hexToRgb } from "@/core/image/color";
import { CANVAS } from "@/core/shirt/design";

const FOLDER = path.join("assets", "garments");
/** Drawn at twice the size, then halved, which smooths every edge. */
const [DRAWN, SENT] = [1.6, 0.8];

await mkdir(FOLDER, { recursive: true });
await Promise.all(PRODUCTS.map(async ({ id, baseColor }) => {
  const { width, height, data } = productPhoto(productRaster(id, DRAWN), DRAWN, hexToRgb(baseColor));
  await sharp(data, { raw: { width, height, channels: 4 } }).removeAlpha().resize(CANVAS.width * SENT, CANVAS.height * SENT).png().toFile(path.join(FOLDER, `${id}.png`));
}));
console.log(`Wrote ${PRODUCTS.length} pictures to ${FOLDER}.`);
