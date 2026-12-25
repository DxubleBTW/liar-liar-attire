/** The garment pictures we send to a try-on engine, and the drawings we compare its results with. */
import { getProduct, productRaster } from "@/catalog/products";
import type { GarmentRef } from "@/core/domain";
import type { Raster } from "@/core/image/raster";
import type { ProductDrawing } from "@/core/product/read-product";
import { BODY, createDesign, type DesignId } from "@/core/shirt/design";
import { shapesToRaster, shirtShapes } from "@/core/shirt/shapes";
import { readAsset } from "./assets";
import type { ImageInput } from "./contracts";
import { loadSharp } from "./images/sharp";
import { platform } from "./platform";
import { sha256Hex } from "./store/memory-store";

const MEASURE_SCALE = 0.5;
const SEND_SCALE = 0.8;

const shirtDrawing = (id: DesignId, scale: number): Raster => shapesToRaster(shirtShapes(createDesign(id)), scale);
const flat = (garment: GarmentRef, scale: number): Raster =>
  garment.kind === "product" ? productRaster(garment.id, scale) : shirtDrawing(garment.kind === "control" ? "plain" : (garment.id as DesignId), scale);

const drawings = new Map<string, ProductDrawing>();
/** What an honest try-on should show. The plain control is a garment like any other here. */
export function drawingOf(garment: GarmentRef): ProductDrawing {
  const hit = drawings.get(garment.id);
  if (hit) return hit;
  const known = garment.kind === "product" ? getProduct(garment.id) : { hemY: BODY.hemY as number, logo: null, stripes: null };
  const drawing: ProductDrawing = { flat: flat(garment, MEASURE_SCALE), scale: MEASURE_SCALE, hemY: known.hemY, logo: known.logo, stripes: known.stripes };
  drawings.set(garment.id, drawing);
  return drawing;
}

/**
 * On our first real person at home the flat test shirt came back as a skirt, so everyone gets a photo-like one now.
 * These two were worn well and are paid for. They keep the picture and title they were bought with.
 */
const FLAT_SHIRT_PEOPLE: ReadonlySet<string> = new Set(["p1", "p3"]);
const PHOTO_SHIRTS: Record<string, string> = { blocks: "Colorful squares print T-shirt" };
const sendsPhoto = (garment: GarmentRef, personId?: string): boolean => garment.kind === "product" || (garment.id in PHOTO_SHIRTS && !(personId && FLAT_SHIRT_PEOPLE.has(personId)));

const TITLES: Record<string, string> = {
  blocks: "White short-sleeve T-shirt printed with a grid of large numbered colored squares",
  grid: "White short-sleeve T-shirt printed with a fine grid of numbered colored squares",
  stripes: "White short-sleeve T-shirt with 13 wide horizontal stripes in different colors",
  plain: "Plain white short-sleeve T-shirt",
};
export function titleOf(garment: GarmentRef, personId?: string): string {
  if (garment.kind === "product") return getProduct(garment.id).tryOnTitle;
  return (sendsPhoto(garment, personId) ? PHOTO_SHIRTS[garment.id] : TITLES[garment.id]) ?? "White short-sleeve T-shirt";
}

const inputs = new Map<string, Promise<ImageInput>>();
/**
 * The picture a shop would send: a photo-like PNG, or the flat print on white for the shirts listed above and the other designs.
 * Its hash says which try-ons are already paid for. Photo-like pictures are therefore files (npm run build:garments), not redrawn here.
 */
export function garmentInput(garment: GarmentRef, personId?: string): Promise<ImageInput> {
  const photo = sendsPhoto(garment, personId);
  const key = `${garment.id} ${photo ? "photo" : "flat"}`;
  let input = inputs.get(key);
  if (!input) {
    input = photo ? readPicture(garment.kind === "product" ? getProduct(garment.id).id : `test-shirt-${garment.id}`) : flatPicture(garment);
    inputs.set(key, input);
    input.catch(() => inputs.delete(key));
  }
  return input;
}

async function readPicture(name: string): Promise<ImageInput> {
  const bytes = await readAsset(`garments/${name}.png`);
  return { bytes, mime: "image/png", hash: sha256Hex(bytes) };
}

/** The file name of a flat shirt for a host that cannot write PNGs. The build saves them there, byte for byte the same. */
export const flatPictureName = (garment: GarmentRef): string => `flat-${garment.kind === "control" ? "plain" : garment.id}`;

function flatPicture(garment: GarmentRef): Promise<ImageInput> {
  return platform() ? readPicture(flatPictureName(garment)) : encodeOnWhite(flat(garment, SEND_SCALE));
}

async function encodeOnWhite({ width, height, data }: Raster): Promise<ImageInput> {
  const sharp = await loadSharp();
  const bytes = new Uint8Array(await sharp(data, { raw: { width, height, channels: 4 } }).flatten({ background: "#ffffff" }).png().toBuffer());
  return { bytes, mime: "image/png", hash: sha256Hex(bytes) };
}
