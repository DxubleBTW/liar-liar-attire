/** The garment pictures we send to a try-on engine, and the drawings we compare its results with. */
import { getProduct, productRaster } from "@/catalog/products";
import type { GarmentRef } from "@/core/domain";
import type { Raster } from "@/core/image/raster";
import type { ProductDrawing } from "@/core/product/read-product";
import { BODY, createDesign, SHIRT_VERSION, type DesignId, type ShirtVersion } from "@/core/shirt/design";
import { shapesToRaster, shirtShapes } from "@/core/shirt/shapes";
import { readAsset } from "./assets";
import type { ImageInput } from "./contracts";
import { sha256Hex } from "./store/memory-store";

const MEASURE_SCALE = 0.5;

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
  blocks: "Colorful squares print T-shirt",
  grid: "Small numbered squares print T-shirt",
  stripes: "Wide multicolor stripes T-shirt",
  plain: "Plain white short-sleeve T-shirt",
};
/** Version 1 of the shirt was sent as a flat drawing. Its picture and title stay, because saved try-ons were bought with them. */
const FIRST_TITLE = "White short-sleeve T-shirt printed with a grid of large numbered colored squares";

export function titleOf(garment: GarmentRef, shirt: ShirtVersion = SHIRT_VERSION): string {
  if (garment.kind === "product") return getProduct(garment.id).tryOnTitle;
  return shirt === "1" ? FIRST_TITLE : (TITLES[garment.id] ?? "White short-sleeve T-shirt");
}

const inputs = new Map<string, Promise<ImageInput>>();
/**
 * The picture a shop would send. Always a file, never drawn here: its hash says which try-ons are already paid for.
 * scripts/build-garments.ts makes the test shirts.
 */
export function garmentInput(garment: GarmentRef, shirt: ShirtVersion = SHIRT_VERSION): Promise<ImageInput> {
  const name = garment.kind === "product" ? getProduct(garment.id).id : `test-shirt-${garment.kind === "control" ? "plain" : garment.id}${shirt === "1" ? "-v1" : ""}`;
  let input = inputs.get(name);
  if (!input) {
    input = readPicture(name);
    inputs.set(name, input);
    input.catch(() => inputs.delete(name));
  }
  return input;
}

async function readPicture(name: string): Promise<ImageInput> {
  const bytes = await readAsset(`garments/${name}.png`);
  return { bytes, mime: "image/png", hash: sha256Hex(bytes) };
}
