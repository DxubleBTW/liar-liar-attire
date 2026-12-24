import { beforeAll, describe, expect, it } from "vitest";
import { getProduct, productRaster } from "@/catalog/products";
import type { ProductId } from "@/catalog/types";
import type { CheckId, Finding, Reading } from "@/core/domain";
import { readTestShirt } from "@/core/detector/read-shirt";
import type { Raster } from "@/core/image/raster";
import { calibrate, type Calibration } from "@/core/product/calibrate";
import { readProduct } from "@/core/product/read-product";
import { createDesign } from "@/core/shirt/design";
import { CALM, type Harmless, type Lie } from "@/sim/changes";
import { MANNEQUINS, type Mannequin } from "@/sim/people";
import { renderGarmentTryOn, renderPerson, renderShirtTryOn } from "@/sim/render";

const design = createDesign("blocks");
const SCALE = 0.5;
const SEED = 4;

interface Person { body: Mannequin; harmless: Harmless; before: Raster; calibration: Calibration | null }
function person(who: number, harmless: Partial<Harmless> = {}, shirtLies: Lie[] = [], backdrop = MANNEQUINS[who]!.backdrop): Person {
  const body = { ...MANNEQUINS[who]!, backdrop };
  const h = { ...CALM, ...harmless };
  const shirt = renderShirtTryOn(body, design, { harmless: h, lies: shirtLies, seed: SEED }).image;
  return { body, harmless: h, before: renderPerson(body, h, SEED), calibration: calibrate(shirt, design, readTestShirt(shirt, design)) };
}
function read(p: Person, id: ProductId, lies: Lie[] = [], swapFor?: ProductId): Reading {
  const { hemY, logo, stripes } = getProduct(id);
  const worn = { raster: productRaster(swapFor ?? id, SCALE), scale: SCALE };
  const image = renderGarmentTryOn(p.body, worn, { harmless: p.harmless, lies, seed: SEED }).image;
  return readProduct({ image, before: p.before, calibration: p.calibration }, { flat: productRaster(id, SCALE), scale: SCALE, hemY, logo, stripes });
}
const of = (r: Reading, check: CheckId): Finding => r.findings.find((f) => f.check === check)!;
const changed = (r: Reading): CheckId[] => r.findings.filter((f) => f.outcome === "changed").map((f) => f.check);

let calm: Person;
beforeAll(() => {
  calm = person(1);
});

describe("an honest product try-on", () => {
  it.each<ProductId>(["harbor-stripe-tee", "halfmoon-logo-tee", "orchard-check-top", "fern-print-top", "everyday-ochre-tee", "boxy-block-tee"])("raises no alarm on %s", (id) => {
    expect(changed(read(calm, id))).toEqual([]);
  });
  it.each<[string, Partial<Harmless>]>([["warm light and folds", { warmth: 0.8, folds: 0.6 }], ["cool dim light", { warmth: -0.8, exposure: 0.8, gradient: 0.5 }], ["soft focus", { blur: 1.6 }]])("is not fooled by %s", (_name, harmless) => {
    const p = person(2, harmless);
    for (const id of ["harbor-stripe-tee", "halfmoon-logo-tee"] as const) expect(changed(read(p, id))).toEqual([]);
  });
  it("only lists an emblem check for a product that has an emblem", () => {
    expect(read(calm, "halfmoon-logo-tee").findings.map((f) => f.check)).toContain("logo");
    expect(read(calm, "everyday-ochre-tee").findings.map((f) => f.check)).not.toContain("logo");
  });
});

describe("known fibs on real products", () => {
  it("measures a hem that was cut short", () => {
    const length = of(read(calm, "everyday-ochre-tee", [{ kind: "short-hem", rows: 1.8 }]), "length");
    expect(length.outcome).toBe("changed");
    expect(length.measured).toBeGreaterThan(-19);
    expect(length.measured).toBeLessThan(-11);
  });
  it("sees a body that was slimmed", () => {
    const outline = of(read(calm, "halfmoon-logo-tee", [{ kind: "narrow", factor: 0.8 }]), "silhouette");
    expect(outline.outcome).toBe("changed");
    expect(outline.measured).toBeLessThan(-12);
  });
  it("sees fabric that changed color", () => {
    const color = of(read(calm, "everyday-ochre-tee", [{ kind: "color-shift", colors: "all", hue: 35, chroma: 1, light: 0 }]), "color");
    expect(color.outcome).toBe("changed");
    expect(color.headline).toContain("yellow");
  });
  it("sees that a print was swapped for plain fabric", () => {
    expect(changed(read(calm, "fern-print-top", [], "everyday-ochre-tee"))).toEqual(expect.arrayContaining(["print", "color"]));
  });
  it("sees that an emblem vanished", () => {
    const logo = of(read(calm, "halfmoon-logo-tee", [], "everyday-ochre-tee"), "logo");
    expect(logo.outcome).toBe("changed");
    expect(logo.severity).toBe("major");
  });
});

describe("when the evidence is too weak", () => {
  it("cannot judge length when the picture ends above the hem", () => {
    expect(of(read(person(1, { cropBottom: 0.45 }), "everyday-ochre-tee"), "length").outcome).toBe("unchecked");
  });
  it("cannot judge anything without a test shirt for this person", () => {
    const r = read({ ...calm, calibration: null }, "harbor-stripe-tee");
    expect(r.findings.length).toBeGreaterThan(0);
    expect(r.findings.every((f) => f.outcome === "unchecked")).toBe(true);
  });
  it("does not use a warped test shirt as a ruler", () => {
    const bent = person(1, {}, [{ kind: "warped-print", amount: 0.6, waves: 3 }]);
    const r = read(bent, "harbor-stripe-tee");
    expect(of(r, "length").outcome).toBe("unchecked");
    expect(of(r, "print").outcome).toBe("unchecked");
  });
  it("does not guess an outline when the wall has the fabric's own color", () => {
    const cream = person(1, {}, [], ["#f4efe2", "#f1ecde"]);
    expect(of(read(cream, "boxy-block-tee"), "silhouette").outcome).toBe("unchecked");
  });
});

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

  it.each(["red", "missing bar", "rectangle"])("checks the emblem for %s", (edit) => {
    const r = edited("halfmoon-logo-tee", (x, y, data, i) => {
      if (x < 260 || x > 390 || y < 178 || y > 310) return;
      if (edit === "red" && data[i]! > 160) data.set([255, 0, 0], i);
      if (edit === "missing bar" && y >= 298) data.set([15, 91, 94], i);
      if (edit === "rectangle" && y < 257) data.set(x > 305 && x < 345 ? [207, 238, 224] : [15, 91, 94], i);
    });
    expect(of(r, "logo").outcome).toBe("changed");
  });

  it("spots modest slimming on pale stripes", () => {
    expect(of(read(calm, "harbor-stripe-tee", [{ kind: "narrow", factor: 0.92 }]), "silhouette").outcome).toBe("changed");
  });
});
