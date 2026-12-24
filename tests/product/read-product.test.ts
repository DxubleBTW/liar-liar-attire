import { beforeAll, describe, expect, it } from "vitest";
import { getProduct, productRaster } from "@/catalog/products";
import type { ProductId } from "@/catalog/types";
import type { CheckId, Finding, Reading } from "@/core/domain";
import { readTestShirt } from "@/core/detector/read-shirt";
import type { Raster } from "@/core/image/raster";
import { calibrate, type Calibration } from "@/core/product/calibrate";
import { readProduct } from "@/core/product/read-product";
import { BODY, createDesign } from "@/core/shirt/design";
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
  it("finds the outline of a white test shirt on a light grey wall, where the photo shows what is wall", () => {
    const pale = person(1, { noise: 1, gradient: 0.05 }, [], ["#ebebed", "#e4e4e6"]);
    for (const id of ["harbor-stripe-tee", "halfmoon-logo-tee"] as const) expect(of(read(pale, id), "silhouette").outcome, id).toBe("ok");
    expect(of(read(pale, "halfmoon-logo-tee", [{ kind: "narrow", factor: 0.85 }]), "silhouette")).toMatchObject({ outcome: "changed" });
  });
  it("does not call an honest outline changed when the wall has the fabric's own color", () => {
    for (const wall of [["#f4efe2", "#f1ecde"], ["#fbfaf6", "#f6f5f1"]] as const) {
      const p = person(1, {}, [], wall);
      for (const id of ["boxy-block-tee", "harbor-stripe-tee"] as const) expect(of(read(p, id), "silhouette").outcome, id).not.toBe("changed");
      expect(of(read(p, "harbor-stripe-tee", [{ kind: "narrow", factor: 0.85 }]), "silhouette").outcome).toBe("changed");
    }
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
