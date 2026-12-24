/** The garment pictures we send to a try-on engine, and the drawings we compare its results with. */
import { readFile } from "node:fs/promises";
import path from "node:path";
import sharp from "sharp";
import { getProduct, productRaster } from "@/catalog/products";
import type { GarmentRef } from "@/core/domain";
import type { Raster } from "@/core/image/raster";
import type { ProductDrawing } from "@/core/product/read-product";
import { BODY, createDesign, type DesignId } from "@/core/shirt/design";
import { shapesToRaster, shirtShapes } from "@/core/shirt/shapes";
import type { ImageInput } from "./contracts";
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

const TITLES: Record<string, string> = {
  blocks: "White short-sleeve T-shirt printed with a grid of large numbered colored squares",
  grid: "White short-sleeve T-shirt printed with a fine grid of numbered colored squares",
  stripes: "White short-sleeve T-shirt with 13 wide horizontal stripes in different colors",
  plain: "Plain white short-sleeve T-shirt",
};
export const titleOf = (garment: GarmentRef): string => (garment.kind === "product" ? getProduct(garment.id).tryOnTitle : (TITLES[garment.id] ?? "White short-sleeve T-shirt"));

const inputs = new Map<string, Promise<ImageInput>>();
/**
 * The picture a shop would send: a photo-like PNG for a product, the flat print on white for a test shirt.
 * Its hash says which try-ons are already paid for. Product pictures are therefore files (npm run build:garments), not redrawn here.
 */
export function garmentInput(garment: GarmentRef): Promise<ImageInput> {
  let input = inputs.get(garment.id);
  if (!input) {
    input = garment.kind === "product" ? readPicture(garment.id) : encodeOnWhite(flat(garment, SEND_SCALE));
    inputs.set(garment.id, input);
    input.catch(() => inputs.delete(garment.id));
  }
  return input;
}

async function readPicture(id: string): Promise<ImageInput> {
  const bytes = new Uint8Array(await readFile(path.join(process.cwd(), "assets", "garments", `${getProduct(id).id}.png`)));
  return { bytes, mime: "image/png", hash: sha256Hex(bytes) };
}

async function encodeOnWhite({ width, height, data }: Raster): Promise<ImageInput> {
  const bytes = new Uint8Array(await sharp(data, { raw: { width, height, channels: 4 } }).flatten({ background: "#ffffff" }).png().toBuffer());
  return { bytes, mime: "image/png", hash: sha256Hex(bytes) };
}
