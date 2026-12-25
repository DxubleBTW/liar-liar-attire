import { describe, expect, it } from "vitest";
import { getProduct, productRaster } from "@/catalog/products";
import type { Reading } from "@/core/domain";
import type { Raster } from "@/core/image/raster";
import { readProduct } from "@/core/product/read-product";
import { BODY } from "@/core/shirt/design";
import { renderGarmentTryOn } from "../drawn/render";
import { SCALE, SEED, of, calm } from "./dressed";

describe("counting the stripes of a top that also has the wrong length", () => {
  const { hemY, logo, stripes } = getProduct("harbor-stripe-tee");
  const flat = productRaster("harbor-stripe-tee", SCALE);
  /** Pulls the garment down from the shoulder. Its print is pulled by its own amount, and what is left at the bottom stays blank. */
  const pulled = (body: number, print: number): Raster => {
    const height = Math.ceil(flat.height * 1.2);
    const out: Raster = { width: flat.width, height, data: new Uint8ClampedArray(flat.width * height * 4) };
    const from = (y: number, by: number): number => Math.round(BODY.shoulderY * SCALE + (y - BODY.shoulderY * SCALE) / by);
    const blank = Math.round((hemY - 60) * SCALE);
    for (let y = 0; y < height; y++) for (let x = 0; x < flat.width; x++) {
      const at = (row: number): number => (row * flat.width + x) * 4;
      const [cloth, ink] = [from(y, body), from(y, print)];
      if (cloth < 0 || cloth >= flat.height || flat.data[at(cloth) + 3]! < 128) continue;
      const lost = print > body && ink > (hemY - 160) * SCALE;
      const source = flat.data[at(ink) + 3]! < 128 || lost ? at(blank) : at(ink);
      out.data.set(flat.data.subarray(source, source + 3), at(y));
      out.data[at(y) + 3] = 255;
    }
    return out;
  };
  const readPulled = (body: number, print: number): Reading => {
    const image = renderGarmentTryOn(calm.body, { raster: pulled(body, print), scale: SCALE }, { harmless: calm.harmless, seed: SEED }).image;
    return readProduct({ image, before: calm.before, calibration: calm.calibration }, { flat, scale: SCALE, hemY, logo, stripes });
  };

  // Our first striped top on a real person: ten wider stripes instead of eleven, and a longer hem.
  it("sees that a stripe is gone from a longer top", () => {
    const reading = readPulled(1.08, 1.12);
    expect(of(reading, "length").outcome).toBe("changed");
    expect(of(reading, "print")).toMatchObject({ outcome: "changed", severity: "major", headline: "The preview shows 10 stripes. The product has 11." });
  });

  it("does not blame the print when a longer top carries all its stripes along", () => {
    const reading = readPulled(1.08, 1.08);
    expect(of(reading, "length").outcome).toBe("changed");
    expect(of(reading, "print")).toMatchObject({ outcome: "ok", headline: "All 11 stripes are there." });
  });

  it("does not take the trousers under a slightly high hem for one more stripe", () => {
    const reading = readPulled(0.96, 0.96);
    expect(of(reading, "length").outcome).toBe("ok");
    expect(of(reading, "print")).toMatchObject({ outcome: "ok", headline: "All 11 stripes are there." });
  });

  it("never names a number of stripes it did not count", () => {
    for (const [body, print] of [[1, 1], [1.08, 1.08], [0.9, 0.9], [0.84, 0.84]] as const) {
      const print_ = of(readPulled(body, print), "print");
      if (print_.outcome === "ok" && print_.headline.startsWith("All")) expect(print_.because).toMatch(/counted/);
    }
  });
});
