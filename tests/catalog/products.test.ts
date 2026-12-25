import { describe, expect, it } from "vitest";
import { getProduct, PRODUCTS, productRaster, productShapes, productSvg } from "@/catalog/products";
import { rgbToOklab, toOklch } from "@/core/image/color";
import { createRaster, type Raster } from "@/core/image/raster";
import { OUTLINE, shapesToRaster } from "@/core/shirt/shapes";
import { MANNEQUINS } from "../drawn/people";
import { renderGarmentTryOn } from "../drawn/render";

const SCALE = 0.5;
const outline = shapesToRaster([{ kind: "path", points: OUTLINE, fill: "#000000", role: "fabric" }], SCALE);
const rasters = new Map<string, Raster>();
const raster = (id: string): Raster => {
  let r = rasters.get(id);
  if (!r) {
    r = productRaster(id, SCALE);
    rasters.set(id, r);
  }
  return r;
};
const EACH = PRODUCTS.map((p): [string, string] => [p.name, p.id]);
let undressed: Raster | undefined;

describe("catalog", () => {
  it("has unique ids and titles of at most 120 characters", () => {
    expect(new Set(PRODUCTS.map((p) => p.id)).size).toBe(PRODUCTS.length);
    for (const { id, title } of PRODUCTS) expect({ id, fits: title.length > 0 && title.length <= 120 }).toEqual({ id, fits: true });
  });

  it("looks products up by id and refuses unknown ones", () => {
    const first = PRODUCTS[0]!;
    expect(getProduct(first.id)).toBe(first);
    expect(() => getProduct("no-such-tee")).toThrow(/Unknown product/);
    expect(() => productShapes("no-such-tee")).toThrow(/Unknown product/);
    const svg = productSvg(first.id, "#ffffff");
    expect(svg.startsWith("<svg")).toBe(true);
    expect(svg).toContain(`aria-label="${first.title}"`);
    expect(svg.match(/<path /g)?.length).toBe(productShapes(first.id).length);
  });
});

describe.each(EACH)("%s", (_name, id) => {
  it("has opaque pixels and nothing opaque outside the tee outline", () => {
    const img = raster(id);
    expect(img.width).toBe(outline.width);
    expect(img.height).toBe(outline.height);
    let opaque = 0;
    const outside: string[] = [];
    for (let i = 3; i < img.data.length; i += 4) {
      if (img.data[i] === 255) opaque++;
      if (img.data[i]! > 0 && outline.data[i] === 0) outside.push(`${((i - 3) / 4) % img.width},${Math.floor((i - 3) / 4 / img.width)}`);
    }
    expect(opaque).toBeGreaterThan(0);
    expect(outside.slice(0, 20)).toEqual([]);
  });

  it("ends where hemY says, within 6 units", () => {
    const img = raster(id);
    let lowest = -1;
    for (let y = img.height - 1; y >= 0 && lowest < 0; y--) {
      for (let x = 0; x < img.width; x++) {
        if (img.data[(y * img.width + x) * 4 + 3]! > 0) {
          lowest = y;
          break;
        }
      }
    }
    const bottom = (lowest + 1) / SCALE;
    expect(Math.abs(bottom - getProduct(id).hemY)).toBeLessThanOrEqual(6);
  });

  it("has no red or orange pixels", () => {
    const img = raster(id);
    const seen = new Map<number, boolean>();
    const warm = new Set<string>();
    for (let p = 0; p < img.data.length; p += 4) {
      if (img.data[p + 3] === 0) continue;
      const r = img.data[p]!;
      const g = img.data[p + 1]!;
      const b = img.data[p + 2]!;
      const key = (r << 16) | (g << 8) | b;
      let bad = seen.get(key);
      if (bad === undefined) {
        const { C, h } = toOklch(rgbToOklab(r, g, b));
        bad = C > 0.05 && h >= 15 && h <= 70;
        seen.set(key, bad);
      }
      if (bad) warm.add(`rgb(${r},${g},${b})`);
    }
    expect([...warm].slice(0, 20)).toEqual([]);
  });

  it("can dress a mannequin", () => {
    const dressed = renderGarmentTryOn(MANNEQUINS[0]!, { raster: raster(id), scale: SCALE }).image;
    const bare = (undressed ??= renderGarmentTryOn(MANNEQUINS[0]!, { raster: createRaster(outline.width, outline.height), scale: SCALE }).image);
    let changed = 0;
    for (let p = 0; p < dressed.data.length; p += 4) {
      if (Math.abs(dressed.data[p]! - bare.data[p]!) + Math.abs(dressed.data[p + 1]! - bare.data[p + 1]!) + Math.abs(dressed.data[p + 2]! - bare.data[p + 2]!) > 30) changed++;
    }
    // The torso alone covers roughly 200 x 400 pixels of the 768 x 1152 picture.
    expect(changed).toBeGreaterThan(20_000);
  });
});

