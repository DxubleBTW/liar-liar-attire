import { describe, expect, it } from "vitest";
import { getProduct, productRaster } from "@/catalog/products";
import type { Raster } from "@/core/image/raster";
import { readProduct } from "@/core/product/read-product";
import { renderGarmentTryOn } from "../drawn/render";
import { SCALE, SEED, of, calm } from "./dressed";

describe("a tee made of two color blocks", () => {
  // On a real try-on the line came out six percent of the garment too low. Nothing was redrawn.
  it.each([[40, 0], [64, 45], [80, 45]])("says that the line moved when it sits %i units lower and the hem %i units higher", (down, up) => {
    const product = getProduct("boxy-block-tee");
    const flat = productRaster(product.id, SCALE);
    const worn: Raster = { ...flat, data: new Uint8ClampedArray(flat.data) };
    for (let y = 610; y < 625 + down; y++) for (let x = 0; x < flat.width; x++) {
      const row = Math.round(y * SCALE);
      const to = (row * flat.width + x) * 4;
      const from = (Math.round((y < 620 + down ? 600 : 640) * SCALE) * flat.width + x) * 4;
      if (flat.data[to + 3]! >= 128 && flat.data[from + 3]! >= 128) worn.data.set(flat.data.subarray(from, from + 3), to);
    }
    for (let y = Math.round((product.hemY - up) * SCALE); y < worn.height; y++) for (let x = 0; x < worn.width; x++) worn.data[(y * worn.width + x) * 4 + 3] = 0;
    const image = renderGarmentTryOn(calm.body, { raster: worn, scale: SCALE }, { harmless: calm.harmless, seed: SEED }).image;
    const reading = readProduct({ image, before: calm.before, calibration: calm.calibration }, { ...product, flat, scale: SCALE });
    expect(of(reading, "length").outcome).toBe("ok");
    expect(of(reading, "print")).toMatchObject({ outcome: "changed", severity: "minor", headline: "The color band moved." });
  });
});
