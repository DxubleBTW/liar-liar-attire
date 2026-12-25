/** Shops often cut a photo off at the neck. These are the sample photos, dressed by the simulator that ships with the app. */
import { describe, expect, it } from "vitest";
import { PRODUCTS, productRaster } from "@/catalog/products";
import type { Reading } from "@/core/domain";
import type { Raster } from "@/core/image/raster";
import { readTestShirt } from "@/core/detector/read-shirt";
import { calibrate } from "@/core/product/calibrate";
import { readProduct } from "@/core/product/read-product";
import { createDesign } from "@/core/shirt/design";
import { PHOTO, seedOf } from "@/sample/scenario";
import { drawingOf } from "@/server/garments";
import { decodeRaster } from "@/server/images/prepare";
import { createPhotoSource } from "@/server/photos";
import { sceneOf } from "@/server/scenes";
import type { Lie } from "@/sim/changes";
import { wearGarment, wearShirt, type Scene } from "@/sim/wear";

const design = createDesign("blocks");
const changed = (r: Reading): string[] => r.findings.filter((f) => f.outcome === "changed").map((f) => `${f.check}: ${f.headline}`);
const unchecked = (r: Reading): string[] => r.findings.filter((f) => f.outcome === "unchecked").map((f) => f.check);

/** The picture moved sideways, as if the person had been redrawn standing somewhere else. */
function moved({ width, height, data }: Raster, by: number): Raster {
  const out = new Uint8ClampedArray(data.length);
  for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) {
    const from = (y * width + Math.min(width - 1, Math.max(0, x - by))) * 4;
    out.set(data.subarray(from, from + 4), (y * width + x) * 4);
  }
  return { width, height, data: out };
}

export const neckDown = (id: string) => describe(`a neck-down photo, ${id}`, () => {
  const setUp = (async () => {
    const scene = (await sceneOf(id)) as Scene;
    const before = await decodeRaster((await createPhotoSource({ uploads: null }).photo(id))!.bytes);
    const { image } = wearShirt(scene, design, { harmless: PHOTO, seed: seedOf(id) });
    const reading = readTestShirt(image, design, before);
    return { scene, before, reading, calibration: calibrate(image, design, reading) };
  })();
  const read = async (product: (typeof PRODUCTS)[number]["id"], { lies = [], change = (image) => image }: { lies?: readonly Lie[]; change?: (image: Raster) => Raster } = {}): Promise<Reading> => {
    const { scene, before, calibration } = await setUp;
    const image = change(wearGarment(scene, { raster: productRaster(product, 0.5), scale: 0.5 }, { harmless: PHOTO, seed: seedOf(id), lies }).image);
    return readProduct({ image, before, calibration }, drawingOf({ kind: "product", id: product }));
  };

  it("raises no alarm about an honest test shirt", async () => {
    const { reading, calibration } = await setUp;
    expect(changed(reading)).toEqual([]);
    expect(calibration).not.toBeNull();
  });

  it.each(PRODUCTS.map((p) => p.id))("checks an honest %s and finds nothing wrong", async (product) => {
    const reading = await read(product);
    expect(changed(reading)).toEqual([]);
    // This photo ends above the hem, so the length has to stay open. Everything else can be seen.
    expect(unchecked(reading).filter((check) => check !== "outfit")).toEqual(id === "m5" ? ["length"] : []);
  });

  it.each(["fern-print-top", "everyday-ochre-tee"] as const)("sees that the body in the %s was slimmed, though the arms moved in with it", async (product) => {
    const outline = (await read(product, { lies: [{ kind: "narrow", factor: 0.8 }] })).findings.find((f) => f.check === "silhouette")!;
    // On this photo the arms touch the edge. When they move, the wall is no witness any more and a person has to look.
    if (id === "m5") return expect(outline.outcome).toBe("unchecked");
    expect(outline.headline).toMatch(/^The preview slimmed the outline/);
  });

  it("does not pass a slimmed body in white stripes, which have no edge on a white wall", async () => {
    const outline = (await read("harbor-stripe-tee", { lies: [{ kind: "narrow", factor: 0.8 }] })).findings.find((f) => f.check === "silhouette")!;
    expect(outline.outcome).not.toBe("ok");
    expect(outline.headline).not.toContain("wider");
  });

  it("refuses to compare when the person stands somewhere else", async () => {
    if (id === "m5") return;
    expect(unchecked(await read("halfmoon-logo-tee", { change: (image) => moved(image, 26) }))).toContain("color");
  });
});
