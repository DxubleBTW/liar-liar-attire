import { describe, expect, it } from "vitest";
import { getProduct, productRaster } from "@/catalog/products";
import type { ProductId } from "@/catalog/types";
import type { Finding, Reading } from "@/core/domain";
import { readProduct } from "@/core/product/read-product";
import { renderGarmentTryOn } from "../drawn/render";
import { SCALE, person, read, of, changed, calm } from "./dressed";

describe("local changes and framing", () => {
  function edited(id: ProductId, change: (x: number, y: number, data: Uint8ClampedArray, i: number) => void) {
    const raster = productRaster(id, SCALE);
    for (let y = 0; y < raster.height; y++) for (let x = 0; x < raster.width; x++) {
      change(x, y, raster.data, (y * raster.width + x) * 4);
    }
    const image = renderGarmentTryOn(calm.body, { raster, scale: SCALE }).image;
    return readProduct({ image, before: calm.before, calibration: calm.calibration }, { ...getProduct(id), flat: productRaster(id, SCALE), scale: SCALE });
  }

  it("rejects another person in either picture", () => {
    const other = person(2);
    for (const p of [{ ...calm, body: other.body }, { ...calm, calibration: other.calibration }]) {
      expect(read(p, "halfmoon-logo-tee").findings.filter(f => f.check !== "color").every(f => f.outcome === "unchecked")).toBe(true);
    }
  });

  it("does not trust a vertically compressed ruler", () => {
    const p = person(0, {}, [{ kind: "squashed", factor: 0.8 }]);
    expect(of(read(p, "everyday-ochre-tee"), "length").outcome).toBe("unchecked");
  });

  it("rejects a shifted picture but tolerates small changes in light", () => {
    const product = getProduct("everyday-ochre-tee");
    const flat = productRaster(product.id, SCALE);
    const image = renderGarmentTryOn(calm.body, { raster: flat, scale: SCALE }).image;
    const check = () => readProduct({ image, before: calm.before, calibration: calm.calibration }, { ...product, flat, scale: SCALE });
    for (let i = 0; i < image.data.length; i++) if (i % 4 !== 3) image.data[i] = image.data[i]! + 4;
    expect(of(check(), "length").outcome).toBe("ok");
    image.data.copyWithin(0, image.width * 36 * 4);
    expect(of(check(), "length").outcome).toBe("unchecked");
  });

  it("spots a blue patch across several stripes", () => {
    const r = edited("harbor-stripe-tee", (x, y, data, i) => {
      if (x > 210 && x < 440 && y > 350 && y < 460) data.set([0, 0, 255], i);
    });
    expect(changed(r).length).toBeGreaterThan(0);
  });

  it("spots a moved emblem even when its shape matches", () => {
    const original = productRaster("halfmoon-logo-tee", SCALE);
    const r = edited("halfmoon-logo-tee", (x, y, data, i) => {
      if (x >= 240 && x <= 420 && y >= 178 && y <= 310) data.set(original.data.subarray(i - 80, i - 77), i);
    });
    expect(of(r, "logo").outcome).toBe("changed");
  });

  /** The emblem slides over plain fabric by this many garment units. */
  function slid(up: number): Reading {
    const original = productRaster("halfmoon-logo-tee", SCALE);
    const rows = Math.round(up * SCALE);
    return edited("halfmoon-logo-tee", (x, y, data, i) => {
      if (x < 260 || x > 390 || y < 178 - rows || y > 310) return;
      const from = 4 * ((y + rows) * original.width + x);
      data.set(y + rows <= 312 ? original.data.subarray(from, from + 4) : [15, 91, 94, 255], i);
    });
  }
  it("allows a top that rides a little higher on the body than the test shirt did", () => {
    expect(of(slid(40), "logo")).toMatchObject({ outcome: "ok" });
  });
  it("still spots an emblem that slid far up the chest", () => {
    expect(of(slid(88), "logo")).toMatchObject({ outcome: "changed", headline: "The emblem moved." });
  });

  /** The emblem, scaled around its middle. */
  function stretched(wide: number, tall: number): Finding {
    const original = productRaster("halfmoon-logo-tee", SCALE);
    const [cx, cy] = [325, 243];
    return of(edited("halfmoon-logo-tee", (x, y, data, i) => {
      if (x < 240 || x > 410 || y < 160 || y > 330) return;
      const from = 4 * (Math.round(cy + (y - cy) / tall) * original.width + Math.round(cx + (x - cx) / wide));
      data.set(original.data.subarray(from, from + 4), i);
    }), "logo");
  }
  it("spots an emblem that was stretched, and says by how much", () => {
    const logo = stretched(1.16, 0.84);
    expect(logo).toMatchObject({ outcome: "changed", severity: "major", headline: "The emblem was stretched sideways." });
    expect(logo.because).toMatch(/1[4-9] percent wider and 1[3-8] percent shorter/);
  });
  it("spots an emblem that was squeezed", () => {
    expect(stretched(0.88, 1.06)).toMatchObject({ outcome: "changed", severity: "minor", headline: "The emblem was squeezed." });
  });
  it("lets a small difference in proportions pass", () => {
    expect(stretched(1.03, 0.98).outcome).toBe("ok");
  });

  it("spots a reversed moon above unchanged bars", () => {
    const original = productRaster("halfmoon-logo-tee", SCALE);
    const r = edited("halfmoon-logo-tee", (x, y, data, i) => {
      const source = 4 * (y * original.width + original.width - 1 - x);
      data.set(original.data.subarray(source, source + 4), i);
    });
    expect(of(r, "logo").outcome).toBe("changed");
  });

  it("distinguishes a new fabric dye from a new emblem", () => {
    const r = edited("halfmoon-logo-tee", (_x, _y, data, i) => {
      if (data[i]! < 50) data.set([115, 35, 80], i);
    });
    expect(of(r, "color").outcome).toBe("changed");
    expect(of(r, "logo").outcome).toBe("ok");
  });

  // A filled corner is as small as a fold. Then we ask for a look, and never call the emblem intact.
  it.each([["red", "changed"], ["missing bar", "changed"], ["rectangle", "unchecked"]])("checks the emblem for %s", (edit, outcome) => {
    const r = edited("halfmoon-logo-tee", (x, y, data, i) => {
      if (x < 260 || x > 390 || y < 178 || y > 310) return;
      if (edit === "red" && data[i]! > 160) data.set([255, 0, 0], i);
      if (edit === "missing bar" && y >= 298) data.set([15, 91, 94], i);
      if (edit === "rectangle" && y < 257) data.set(x > 305 && x < 345 ? [207, 238, 224] : [15, 91, 94], i);
    });
    expect(of(r, "logo").outcome).toBe(outcome);
  });

  it("spots modest slimming on pale stripes", () => {
    expect(of(read(calm, "harbor-stripe-tee", [{ kind: "narrow", factor: 0.92 }]), "silhouette").outcome).toBe("changed");
  });
});
