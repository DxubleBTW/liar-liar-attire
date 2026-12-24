/**
 * Draws the product pictures and the test shirt we send to a try-on engine, once, into assets/garments.
 * A new picture has a new hash, so every try-on already paid for would be bought again. Only run this on purpose.
 * Usage: npm run build:garments
 */
import { mkdir } from "node:fs/promises";
import path from "node:path";
import sharp from "sharp";
import { productPhoto } from "@/catalog/photo";
import { PRODUCTS, productRaster } from "@/catalog/products";
import { hexToRgb } from "@/core/image/color";
import { CANVAS, createDesign, FABRIC } from "@/core/shirt/design";
import { shapesToRaster, shirtShapes } from "@/core/shirt/shapes";

const FOLDER = path.join("assets", "garments");
/** Drawn at twice the size, then halved, which smooths every edge. */
const [DRAWN, SENT] = [1.6, 0.8];

await mkdir(FOLDER, { recursive: true });
const garments = [
  ...PRODUCTS.map(({ id, baseColor }) => ({ name: id as string, drawing: productRaster(id, DRAWN), fabric: baseColor as string })),
  { name: "test-shirt-blocks", drawing: shapesToRaster(shirtShapes(createDesign("blocks")), DRAWN), fabric: FABRIC as string },
];
await Promise.all(garments.map(async ({ name, drawing, fabric }) => {
  const { width, height, data } = productPhoto(drawing, DRAWN, hexToRgb(fabric));
  await sharp(data, { raw: { width, height, channels: 4 } }).removeAlpha().resize(CANVAS.width * SENT, CANVAS.height * SENT).png().toFile(path.join(FOLDER, `${name}.png`));
}));
console.log(`Wrote ${garments.length} pictures to ${FOLDER}.`);
