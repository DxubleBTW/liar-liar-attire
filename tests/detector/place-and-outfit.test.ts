/** Fibs from the first real try-ons: a shirt drawn as a skirt, a top that was never put on, and trousers and shoes repainted. */
import { describe, expect, it } from "vitest";
import { getProduct, productRaster } from "@/catalog/products";
import type { ProductId } from "@/catalog/types";
import type { CheckId, Finding, Reading } from "@/core/domain";
import { locate } from "@/core/detector/locate";
import { readTestShirt } from "@/core/detector/read-shirt";
import { shouldersOf } from "@/core/detector/place";
import { THRESHOLDS } from "@/core/detector/thresholds";
import type { Raster } from "@/core/image/raster";
import { calibrate } from "@/core/product/calibrate";
import { readProduct, type ProductDrawing } from "@/core/product/read-product";
import { createDesign, type DesignId } from "@/core/shirt/design";
import { CALM } from "@/sim/changes";
import { MANNEQUINS } from "../drawn/people";
import { renderGarmentTryOn, renderPerson, renderShirtTryOn } from "../drawn/render";

const body = MANNEQUINS[1]!;
const before = renderPerson(body, CALM, 2);
const worn = (id: DesignId): Raster => renderShirtTryOn(body, createDesign(id), { lies: [], harmless: CALM, seed: 2 }).image;
const of = (r: Reading, check: CheckId): Finding => r.findings.find((f) => f.check === check)!;

/** Moves the shirt down the picture. Above `from`, the original photo shows again, old clothes included. */
function slipped(image: Raster, by: number, from: number): Raster {
  const out: Raster = { ...before, data: new Uint8ClampedArray(before.data) };
  const row = image.width * 4;
  for (let y = from; y < image.height; y++) out.data.set(image.data.subarray((y - by) * row, (y - by + 1) * row), y * row);
  return out;
}
/** The skirt we really got: the old top down to the waist, and below it the shirt from just above its first printed row. */
function asSkirt(image: Raster, by: number): Raster {
  const [out, row] = [{ ...before, data: new Uint8ClampedArray(before.data) }, image.width * 4];
  const design = createDesign("blocks");
  const { surface, cells } = locate(image, design, THRESHOLDS.minMarksFound)!;
  const first = Math.min(...cells.map((c) => c.row));
  const waist = Math.round(surface.at(1.5, first).y - surface.slope(1.5, first).perRow.y * 0.6);
  for (let y = waist; y + by < image.height; y++) out.data.set(image.data.subarray(y * row, (y + 1) * row), (y + by) * row);
  return out;
}
/** Puts a ceiling hatch, a rim, a door and a painted wall behind the person, as in a real room. The person and their clothes stay as they are. */
function busyRoom(image: Raster): Raster {
  const out: Raster = { ...image, data: new Uint8ClampedArray(image.data) };
  const isWall = (p: number): boolean => [0, 1, 2].every((c) => Math.abs(image.data[p + c]! - before.data[p + c]!) < 8 && Math.abs(before.data[p + c]! - before.data[8 + c]!) < 26);
  const things = [[0.12, 0, 0.88, 0.2, [92, 70, 52]], [0, 0.22, 1, 0.26, [240, 238, 232]], [0.55, 0.3, 0.95, 0.98, [205, 200, 190]], [0, 0.26, 0.55, 0.9, [40, 88, 130]]] as const;
  for (const [x0, y0, x1, y1, color] of things) for (let y = Math.floor(y0 * image.height); y < y1 * image.height; y++) for (let x = Math.floor(x0 * image.width); x < x1 * image.width; x++) {
    const p = (y * image.width + x) * 4;
    if (isWall(p)) out.data.set(color, p);
  }
  return out;
}
function repainted(image: Raster, fromShare: number): Raster {
  const out: Raster = { ...image, data: new Uint8ClampedArray(image.data) };
  for (let y = Math.floor(image.height * fromShare); y < image.height; y++) for (let x = Math.floor(image.width * 0.3); x < image.width * 0.7; x++) {
    const p = (y * image.width + x) * 4;
    if (Math.abs(before.data[p]! - before.data[y * image.width * 4 + 8]!) > 25) out.data.set([150, 100, 75], p);
  }
  return out;
}

describe("where the shirt sits", () => {
  it.each(["blocks", "grid", "stripes"] as const)("is fine for an honest %s shirt", (id) => {
    expect(of(readTestShirt(worn(id), createDesign(id), before), "place").outcome).toBe("ok");
  });

  it.each([["blocks", 0.47], ["blocks", 0.54], ["stripes", 0.47], ["stripes", 0.54]] as const)("is wrong when the %s shirt hangs from the waist and starts at %s of the picture", (id, from) => {
    const image = worn(id);
    const by = Math.round(image.height * 0.24);
    const reading = readTestShirt(slipped(image, by, Math.round(image.height * from)), createDesign(id), before);
    expect(of(reading, "place")).toMatchObject({ outcome: "changed", severity: "major", headline: "The shirt is not worn as a shirt." });
  });

  // Our first photo of a real person at home: a door and a ceiling behind them, and the shirt came back as a skirt.
  it("is wrong in a busy room too, when the chest still shows the old top", () => {
    const image = worn("blocks");
    const design = createDesign("blocks");
    const [room, low] = [busyRoom(before), busyRoom(asSkirt(image, Math.round(image.height * 0.2)))];
    expect(shouldersOf(room, room.width / 2)).toBeNull();
    const reading = readTestShirt(low, design, room);
    expect(of(reading, "place")).toMatchObject({ outcome: "changed", severity: "major", headline: "The shirt is not worn as a shirt." });
    expect(calibrate(low, design, reading)).toBeNull();
  });

  it("raises no alarm in a busy room when the shirt is worn as it should be", () => {
    const [room, image] = [busyRoom(before), busyRoom(worn("blocks"))];
    expect(of(readTestShirt(image, createDesign("blocks"), room), "place").outcome).not.toBe("changed");
  });

  it("does not take long hair over both sides of the chest for the old top", () => {
    const hair = (image: Raster): Raster => {
      const out: Raster = { ...image, data: new Uint8ClampedArray(image.data) };
      for (const [from, to] of [[0.36, 0.44], [0.56, 0.64]] as const) for (let y = Math.floor(image.height * 0.1); y < image.height * 0.36; y++) for (let x = Math.floor(from * image.width); x < to * image.width; x++) out.data.set([58, 40, 30], (y * image.width + x) * 4);
      return out;
    };
    const [room, image] = [hair(busyRoom(before)), hair(busyRoom(worn("blocks")))];
    expect(of(readTestShirt(image, createDesign("blocks"), room), "place").outcome).toBe("unchecked");
  });

  it("is never guessed without the original photo, and such a shirt is no ruler", () => {
    const image = worn("blocks");
    const low = slipped(image, Math.round(image.height * 0.24), Math.round(image.height * 0.47));
    const design = createDesign("blocks");
    expect(of(readTestShirt(low, design), "place").outcome).toBe("unchecked");
    expect(of(readTestShirt(image, design), "place").outcome).toBe("unchecked");
    expect(calibrate(low, design, readTestShirt(low, design, before))).toBeNull();
  });
});

describe("a product that was never put on", () => {
  const design = createDesign("blocks");
  const shirt = worn("blocks");
  const calibration = calibrate(shirt, design, readTestShirt(shirt, design, before));
  const drawing = (id: ProductId): ProductDrawing => ({ flat: productRaster(id, 0.5), scale: 0.5, ...pick(id) });
  const pick = (id: ProductId): Pick<ProductDrawing, "hemY" | "logo" | "stripes"> => {
    const { hemY, logo, stripes } = getProduct(id);
    return { hemY, logo, stripes };
  };
  const honest = (id: ProductId): Raster => renderGarmentTryOn(body, { raster: productRaster(id, 0.5), scale: 0.5 }, { harmless: CALM, lies: [], seed: 2 }).image;
  const read = (id: ProductId, image: Raster): Reading => readProduct({ image, before, calibration }, drawing(id));
  const products: ProductId[] = ["harbor-stripe-tee", "halfmoon-logo-tee", "orchard-check-top"];

  it.each(products)("is caught when the preview of %s still shows the old top", (id) => {
    const reading = read(id, before);
    expect(of(reading, "place")).toMatchObject({ outcome: "changed", severity: "major", headline: "The top was not put on." });
  });

  it.each(products)("is caught when %s is worn as a skirt below the old top", (id) => {
    const image = honest(id);
    const place = of(read(id, slipped(image, Math.round(image.height * 0.24), Math.round(image.height * 0.5))), "place");
    expect(place).toMatchObject({ outcome: "changed", severity: "major" });
    expect(place.because).toContain("like a skirt");
  });

  it("says nothing about the color or print of a top that is not there", () => {
    const reading = read("halfmoon-logo-tee", before);
    for (const check of ["color", "length", "silhouette", "print", "logo"] as const) expect(of(reading, check), check).toMatchObject({ outcome: "unchecked" });
    expect(of(reading, "outfit").outcome).toBe("ok");
  });

  it.each(products)("is no worry for an honest %s", (id) => {
    expect(of(read(id, honest(id)), "place").outcome).toBe("ok");
  });

  it("does not blame a new top for looking like the old one", () => {
    // The same picture went in and came out, and the person already wore this very top.
    const image = honest("everyday-ochre-tee");
    const reading = readProduct({ image, before: image, calibration }, drawing("everyday-ochre-tee"));
    expect(of(reading, "place").outcome).toBe("ok");
    expect(of(reading, "color").outcome).toBe("ok");
  });
});

describe("shouldersOf", () => {
  it("finds the shoulders of every mannequin, raised or lowered arms alike", () => {
    for (const m of MANNEQUINS) {
      const y = shouldersOf(renderPerson(m, CALM, 3), before.width / 2)! / before.height;
      expect(y, m.id).toBeGreaterThan(0.1);
      expect(y, m.id).toBeLessThan(0.32);
    }
  });
  it("is not fooled by a wall that glows behind the person", () => {
    const [cx, cy] = [before.width / 2, before.height * 0.35];
    const glow: Raster = { ...before, data: before.data.map((v, i) => {
      const [x, y] = [Math.floor(i / 4) % before.width, Math.floor(i / 4 / before.width)];
      return i % 4 === 3 ? v : v * (1.05 - 0.55 * Math.min(1, Math.hypot(x - cx, y - cy) / before.height));
    }) };
    expect(Math.abs(shouldersOf(glow, cx)! - shouldersOf(before, cx)!)).toBeLessThanOrEqual(before.height / 60);
  });
  it("gives up on a busy wall", () => {
    const busy: Raster = { ...before, data: before.data.map((v, i) => (Math.floor(i / 4 / 24) % 2 ? v : 255 - v)) };
    expect(shouldersOf(busy, before.width / 2)).toBeNull();
  });
});

describe("the other clothes", () => {
  const design = createDesign("blocks");
  const shirt = worn("blocks");
  const calibration = calibrate(shirt, design, readTestShirt(shirt, design, before));
  const { hemY, logo, stripes } = getProduct("harbor-stripe-tee");
  const flat = productRaster("harbor-stripe-tee", 0.5);
  const preview = renderGarmentTryOn(body, { raster: flat, scale: 0.5 }, { harmless: CALM, lies: [], seed: 2 }).image;
  const read = (image: Raster): Reading => readProduct({ image, before, calibration }, { flat, scale: 0.5, hemY, logo, stripes });

  it("are fine when only the garment changed", () => {
    expect(of(read(preview), "outfit").outcome).toBe("ok");
  });

  it("are not blamed for what the old top used to cover", () => {
    // The old grey top hangs 12 percent of the picture lower than the new garment.
    const longer: Raster = { ...before, data: new Uint8ClampedArray(before.data) };
    const [from, to] = [Math.floor(before.height * 0.5), Math.floor(before.height * 0.66)];
    for (let y = from; y < to; y++) for (let x = Math.floor(before.width * 0.36); x < before.width * 0.64; x++) longer.data.set([125, 138, 134, 255], (y * before.width + x) * 4);
    expect(of(readProduct({ image: preview, before: longer, calibration }, { flat, scale: 0.5, hemY, logo, stripes }), "outfit").outcome).toBe("ok");
  });

  it("are left alone when the photo ends just below the hem", () => {
    const rows = Math.round(before.height * 0.62);
    const cut = (r: Raster): Raster => ({ width: r.width, height: rows, data: r.data.slice(0, r.width * rows * 4) });
    const design = createDesign("blocks");
    const ruler = calibrate(cut(shirt), design, readTestShirt(cut(shirt), design, cut(before)));
    const reading = readProduct({ image: cut(repainted(preview, 0.59)), before: cut(before), calibration: ruler }, { flat, scale: 0.5, hemY, logo, stripes });
    expect(of(reading, "outfit")).toMatchObject({ outcome: "ok", headline: "Hardly any other clothes are in view." });
  });

  it("are not blamed when the garment is drawn too long", () => {
    // The same picture, but the shop's drawing says the garment should end higher.
    const reading = readProduct({ image: preview, before, calibration }, { flat, scale: 0.5, hemY: hemY - 160, logo, stripes });
    expect(of(reading, "length")).toMatchObject({ outcome: "changed" });
    expect(of(reading, "length").measured).toBeGreaterThan(0);
    expect(of(reading, "outfit").outcome).toBe("ok");
  });

  it("are reported when trousers and shoes were repainted, and the garment is still checked", () => {
    const reading = read(repainted(preview, 0.66));
    expect(of(reading, "outfit")).toMatchObject({ outcome: "changed", severity: "minor" });
    for (const check of ["color", "length", "print"] as const) expect(of(reading, check).outcome, check).toBe("ok");
  });
});
