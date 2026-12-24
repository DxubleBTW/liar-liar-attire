/** What we send to a try-on engine has to look like a shop photo and still be the garment we measure against. */
import { beforeAll, describe, expect, it } from "vitest";
import sharp from "sharp";
import { PRODUCTS } from "@/catalog/products";
import { rgbToOklab } from "@/core/image/color";
import { median } from "@/core/image/raster";
import { dyeDistance } from "@/core/product/flatten";
import { createDesign } from "@/core/shirt/design";
import { readTestShirt } from "@/core/detector/read-shirt";
import { drawingOf, garmentInput, titleOf } from "@/server/garments";
import { decodeRaster } from "@/server/images/prepare";

const shirt = { kind: "test-shirt", id: "blocks" } as const;

describe.each([...PRODUCTS.map((p) => ({ kind: "product", id: p.id }) as const), shirt])("the picture of $id", (garment) => {
  let sent: { data: Buffer; width: number; height: number };
  beforeAll(async () => {
    const { data, info } = await sharp((await garmentInput(garment)).bytes).raw().toBuffer({ resolveWithObject: true });
    sent = { data, width: info.width, height: info.height };
  });
  const at = (x: number, y: number): [number, number, number] => {
    const p = (y * sent.width + x) * 3;
    return [sent.data[p]!, sent.data[p + 1]!, sent.data[p + 2]!];
  };

  it("has the same colors and print as the drawing, give or take the shade", () => {
    const { flat } = drawingOf(garment);
    const off: number[] = [];
    for (let y = 40; y < flat.height; y += 9) for (let x = 10; x < flat.width; x += 9) {
      const p = (y * flat.width + x) * 4;
      if (flat.data[p + 3] !== 255) continue;
      const now = at(Math.round((x + 0.5) * sent.width / flat.width - 0.5), Math.round((y + 0.5) * sent.height / flat.height - 0.5));
      off.push(dyeDistance(rgbToOklab(...now), rgbToOklab(flat.data[p]!, flat.data[p + 1]!, flat.data[p + 2]!)));
    }
    expect(off.length).toBeGreaterThan(1000);
    expect(median(off)).toBeLessThan(3);
    // Edges of the print land on either side of a pixel. Everything else stays close.
    expect(off.filter((d) => d > 8).length / off.length).toBeLessThan(0.08);
  });

  it("is not a flat drawing: one dye shows many shades", () => {
    const { flat } = drawingOf(garment);
    const shades = new Set<number>();
    for (let y = 0; y < flat.height; y += 4) for (let x = 0; x < flat.width; x += 4) {
      if (flat.data[(y * flat.width + x) * 4 + 3] === 255) shades.add(at(Math.floor(x * sent.width / flat.width), Math.floor(y * sent.height / flat.height))[1]);
    }
    expect(shades.size).toBeGreaterThan(25);
  });

  it("is named the way a shop names a T-shirt", () => {
    expect(titleOf(garment)).toMatch(/T-shirt$/);
    expect(titleOf(garment).length).toBeLessThan(40);
  });
});

describe("the picture of the numbered test shirt", () => {
  it("still reads as the shirt we printed, folds and all", async () => {
    const raster = await decodeRaster((await garmentInput(shirt)).bytes, 1536);
    const { findings } = readTestShirt(raster, createDesign("blocks"));
    for (const check of ["marks", "order", "width", "print", "color", "numbers"]) expect(findings.find((f) => f.check === check)?.outcome, check).toBe("ok");
    expect(findings.filter((f) => f.outcome === "changed")).toEqual([]);
  });

  it("stays the flat drawing for the two people whose test shirt is already paid for", async () => {
    const [mine, theirs] = await Promise.all([garmentInput(shirt, "own-me"), garmentInput(shirt, "p1")]);
    expect(theirs.hash).not.toBe(mine.hash);
    expect((await garmentInput(shirt, "p3")).hash).toBe(theirs.hash);
    expect((await garmentInput(shirt)).hash).toBe(mine.hash);
    expect(titleOf(shirt, "p1")).toBe("White short-sleeve T-shirt printed with a grid of large numbered colored squares");
  });
});
