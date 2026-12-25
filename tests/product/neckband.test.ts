import { beforeAll, describe, expect, it } from "vitest";
import { getProduct, productRaster } from "@/catalog/products";
import type { ProductId } from "@/catalog/types";
import type { Finding } from "@/core/domain";
import { readTestShirt } from "@/core/detector/read-shirt";
import type { Raster } from "@/core/image/raster";
import { calibrate, type Calibration } from "@/core/product/calibrate";
import { readProduct } from "@/core/product/read-product";
import { createDesign } from "@/core/shirt/design";
import { NECK } from "@/core/shirt/shapes";
import { CALM, type Harmless } from "@/sim/changes";
import { MANNEQUINS, type Mannequin } from "../drawn/people";
import { renderGarmentTryOn, renderPerson, renderShirtTryOn } from "../drawn/render";

const design = createDesign("blocks");
const SCALE = 0.5;
const SEED = 4;

interface Person { body: Mannequin; harmless: Harmless; before: Raster; calibration: Calibration | null }
function person(who: number, harmless: Partial<Harmless> = {}): Person {
  const body = MANNEQUINS[who]!;
  const h = { ...CALM, ...harmless };
  const shirt = renderShirtTryOn(body, design, { harmless: h, seed: SEED }).image;
  return { body, harmless: h, before: renderPerson(body, h, SEED), calibration: calibrate(shirt, design, readTestShirt(shirt, design)) };
}

/** The color finding for a top whose neckband was dyed, or left as it is. */
function colorOf(p: Person, id: ProductId, dye?: readonly [number, number, number]): Finding {
  const raster = productRaster(id, SCALE);
  const at = (x: number, y: number): number => 4 * (Math.round(y * SCALE) * raster.width + Math.round(x * SCALE));
  const band = [...raster.data.slice(at(650, 207), at(650, 207) + 3)];
  if (dye) for (let y = 0; y < 230; y += 1 / SCALE) for (let x = NECK.left - 40; x < NECK.right + 40; x += 1 / SCALE) {
    const i = at(x, y);
    if (raster.data[i + 3] && band.every((v, c) => Math.abs(raster.data[i + c]! - v) < 12)) raster.data.set(dye, i);
  }
  const image = renderGarmentTryOn(p.body, { raster, scale: SCALE }, { harmless: p.harmless, seed: SEED }).image;
  const reading = readProduct({ image, before: p.before, calibration: p.calibration }, { ...getProduct(id), flat: productRaster(id, SCALE), scale: SCALE });
  return reading.findings.find((f) => f.check === "color")!;
}

describe("a neckband in another color", () => {
  let calm: Person;
  beforeAll(() => {
    calm = person(1);
  });
  it("is reported, with both colors and its place", () => {
    const color = colorOf(calm, "harbor-stripe-tee", [29, 45, 95]);
    expect(color).toMatchObject({ outcome: "changed", severity: "major", headline: "The neckband came out blue." });
    expect(color.because).toContain("grey");
    expect(color.regions).toHaveLength(1);
  });
  it("is reported on a colored top too", () => {
    expect(colorOf(calm, "halfmoon-logo-tee", [245, 245, 240])).toMatchObject({ outcome: "changed", severity: "major", headline: "The neckband came out white." });
  });
});

describe("an honest neckband raises no alarm", () => {
  const LIGHTS: [string, Partial<Harmless>][] = [["calm light", {}], ["warm light and folds", { warmth: 0.8, folds: 0.6 }], ["cool dim light", { warmth: -0.8, exposure: 0.8, gradient: 0.5 }], ["a shadow", { shadow: 0.8 }]];
  const TOPS: [ProductId, ProductId][] = [["harbor-stripe-tee", "halfmoon-logo-tee"], ["orchard-check-top", "fern-print-top"], ["everyday-ochre-tee", "boxy-block-tee"], ["harbor-stripe-tee", "orchard-check-top"]];
  it.each(LIGHTS.flatMap(([light, harmless], i) => [0, 1].map((k) => [`person ${(i + k) % 4} in ${light}`, (i + k) % 4, harmless, TOPS[(i + 2 * k) % 4]!] as const)))("%s", (_name, who, harmless, tops) => {
    const p = person(who, harmless);
    for (const id of tops) expect(colorOf(p, id).headline, id).not.toMatch(/neckband/);
  });
});
