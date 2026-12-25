/**
 * Prints our sample products onto photos of blank T-shirts on hangers: the product photos of the sample shop, and the
 * three pairs on the first page, where one shirt of each pair carries a fib. Usage: npm run build:clothes
 */
import { mkdir, readFile } from "node:fs/promises";
import path from "node:path";
import sharp from "sharp";
import { darker } from "@/catalog/drawings";
import { drawProduct, getProduct, PRODUCTS, productShapes } from "@/catalog/products";
import { fromLinear, hexToRgb, toLinear } from "@/core/image/color";
import { shapesToRaster, withoutSeams, type Shape } from "@/core/shirt/shapes";
import { STEADY } from "@/sim/changes";
import { readPlate } from "@/sim/plate";
import { wearGarment } from "@/sim/wear";
import { PRODUCT_PHOTO, productPhotoUrl } from "@/ui/pictures";
import { FIBBED, fibbedUrl, type FibbedGarment } from "@/ui/clothes";

/** The part of the 1024 by 1536 photo that ends up in the picture. */
const CUT = { left: 44, top: 60, width: 932, height: 1398 };
/** The two inks of these products, as src/catalog/products.ts prints them. */
const [NAVY, MINT] = ["#1f2f5c", "#cfeee0"];
const DETAIL = 1;
/** The ribbed neckband in the three photos, front and back. It sits in the same place in all of them. */
const RIB = [
  "371,270 378,295 390,322 410,348 440,375 470,390 510,397 550,390 580,375 605,352 625,325 640,298 649,272 618,256 617,270 608,298 595,322 572,345 545,361 510,366 475,362 445,347 425,325 411,298 402,270 401,256",
  "404,262 440,273 470,280 510,282 550,280 585,271 612,260 611,290 590,299 550,308 510,310 470,308 430,300 410,291",
];

const stretch = (shapes: readonly Shape[], wide: number, tall: number): Shape[] => {
  const { x, y, w, h } = getProduct("halfmoon-logo-tee").logo!;
  const [cx, cy] = [x + w / 2, y + h / 2];
  return shapes.map((s) => (s.kind === "path" && s.fill === MINT ? { ...s, points: s.points.map(([px, py]) => [cx + (px - cx) * wide, cy + (py - cy) * tall] as const) } : s));
};
/** The drawing has one flat collar. Here the photo's own neckband is dyed instead, so the drawn one becomes plain cloth. */
const plainNeck = (shapes: readonly Shape[], cloth: string): Shape[] => shapes.map((s) => (s.role === "collar" ? { ...s, fill: cloth } : s));
const FIB: Record<FibbedGarment["id"], (id: string) => Shape[]> = {
  neckband: productShapes,
  emblem: (id) => stretch(productShapes(id), 1.18, 0.88),
  stripes: (id) => drawProduct({ ...getProduct(id), stripes: 10 }),
};

/** Changes the color of the cloth and keeps the light on it. */
async function dyeNeckband(data: Uint8ClampedArray, width: number, height: number, from: string, to: string): Promise<void> {
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}">${RIB.map((points) => `<polygon points="${points}" fill="#fff"/>`).join("")}</svg>`;
  const mask = await sharp(Buffer.from(svg)).flatten({ background: "#000" }).blur(0.8).extractChannel(0).raw().toBuffer();
  const [old, dye] = [hexToRgb(from).map(toLinear), hexToRgb(to).map(toLinear)];
  mask.forEach((m, i) => {
    if (m === 0) return;
    for (let c = 0; c < 3; c++) {
      const was = toLinear(data[i * 4 + c]!);
      data[i * 4 + c] = fromLinear(was + ((was / old[c]!) * dye[c]! - was) * (m / 255));
    }
  });
}

/** One shirt on a hanger, with nothing behind it. */
async function hang(file: string, hanger: number, drawn: readonly Shape[], cloth: string, rib: string): Promise<void> {
  const plate = await readPlate(new Uint8Array(await readFile(path.join("assets", "plates", `tee-${hanger}.plate`))));
  const { width, height } = plate;
  const shapes = withoutSeams(plainNeck(drawn, cloth));
  const { data } = wearGarment({ plate, behind: null }, { raster: shapesToRaster(shapes, DETAIL), scale: DETAIL }, { harmless: STEADY }).image;
  await dyeNeckband(data, width, height, cloth, rib);
  const wire = await sharp(path.join("assets", "plates", `tee-${hanger}-hanger.png`)).extractChannel(0).raw().toBuffer();
  const hook = await sharp({ create: { width, height, channels: 3, background: "#1b1a20" } }).joinChannel(wire, { raw: { width, height, channels: 1 } }).png().toBuffer();
  // Two steps, because sharp would cut before it lays the shirt over the hanger.
  const hung = await sharp(hook).composite([{ input: Buffer.from(data.buffer, data.byteOffset, data.byteLength), raw: { width, height, channels: 4 } }]).png().toBuffer();
  const { size } = await sharp(hung).extract(CUT).resize(PRODUCT_PHOTO.width, PRODUCT_PHOTO.height).webp({ quality: 84, alphaQuality: 90, effort: 6 }).toFile(path.join("public", file));
  console.log(`${file} ${Math.round(size / 1024)} kB`);
}

const fibbed = ({ id, product, hanger }: FibbedGarment, fib: boolean): Promise<void> => {
  const cloth = getProduct(product).baseColor;
  return hang(fibbedUrl(id, fib), hanger, fib ? FIB[id](product) : productShapes(product), cloth, fib && id === "neckband" ? NAVY : darker(cloth, 0.7));
};
/** The normal product photos of the sample shop. */
const productPhoto = (id: string, n: number): Promise<void> => {
  const shapes = productShapes(id);
  const cloth = getProduct(id).baseColor;
  return hang(productPhotoUrl(id), (n % 3) + 1, shapes, cloth, shapes.find((s) => s.role === "collar")?.fill ?? darker(cloth, 0.7));
};

/** Name one of the two to draw only that part, for example `npm run build:clothes -- products`. */
const parts = {
  clothes: () => FIBBED.flatMap((garment) => [fibbed(garment, false), fibbed(garment, true)]),
  products: () => PRODUCTS.map((p, n) => productPhoto(p.id, n)),
};
for (const [folder, start] of Object.entries(parts)) {
  if (process.argv[2] && process.argv[2] !== folder) continue;
  await mkdir(path.join("public", folder), { recursive: true });
  await Promise.all(start());
}
