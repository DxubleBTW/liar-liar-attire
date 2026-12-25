import { getProduct, productRaster } from "@/catalog/products";
import type { ProductId } from "@/catalog/types";
import type { CheckId, Finding, Reading } from "@/core/domain";
import { readTestShirt } from "@/core/detector/read-shirt";
import type { Raster } from "@/core/image/raster";
import { calibrate, type Calibration } from "@/core/product/calibrate";
import { readProduct } from "@/core/product/read-product";
import { createDesign } from "@/core/shirt/design";
import { CALM, type Harmless, type Lie } from "@/sim/changes";
import { MANNEQUINS, type Mannequin } from "../drawn/people";
import { renderGarmentTryOn, renderPerson, renderShirtTryOn } from "../drawn/render";

export const design = createDesign("blocks");
export const SCALE = 0.5;
export const SEED = 4;

export interface Person { body: Mannequin; harmless: Harmless; before: Raster; calibration: Calibration | null }
export function person(who: number, harmless: Partial<Harmless> = {}, shirtLies: Lie[] = [], backdrop = MANNEQUINS[who]!.backdrop): Person {
  const body = { ...MANNEQUINS[who]!, backdrop };
  const h = { ...CALM, ...harmless };
  const shirt = renderShirtTryOn(body, design, { harmless: h, lies: shirtLies, seed: SEED }).image;
  return { body, harmless: h, before: renderPerson(body, h, SEED), calibration: calibrate(shirt, design, readTestShirt(shirt, design)) };
}
export function read(p: Person, id: ProductId, lies: Lie[] = [], swapFor?: ProductId): Reading {
  const { hemY, logo, stripes } = getProduct(id);
  const worn = { raster: productRaster(swapFor ?? id, SCALE), scale: SCALE };
  const image = renderGarmentTryOn(p.body, worn, { harmless: p.harmless, lies, seed: SEED }).image;
  return readProduct({ image, before: p.before, calibration: p.calibration }, { flat: productRaster(id, SCALE), scale: SCALE, hemY, logo, stripes });
}
export const of = (r: Reading, check: CheckId): Finding => r.findings.find((f) => f.check === check)!;
export const changed = (r: Reading): CheckId[] => r.findings.filter((f) => f.outcome === "changed").map((f) => f.check);

export const calm = person(1);
