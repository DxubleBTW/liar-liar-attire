/** What we send to a try-on engine has to look like a shop photo and still be the garment we measure against. */
import { readFile } from "node:fs/promises";
import { beforeAll, describe, expect, it } from "vitest";
import sharp from "sharp";
import { PRODUCTS } from "@/catalog/products";
import { rgbToOklab, type Oklab } from "@/core/image/color";
import { median } from "@/core/image/raster";
import { dyeDistance } from "@/core/product/flatten";
import { COLOR_KEYS, COLOR_LAB, createDesign } from "@/core/shirt/design";
import { drawingOf, garmentInput, titleOf } from "@/server/garments";
import { decodeRaster } from "@/server/images/prepare";
import { readPlate } from "@/sim/plate";

const shirt = { kind: "test-shirt", id: "blocks" } as const;

describe.each(PRODUCTS.map((p) => ({ kind: "product", id: p.id }) as const))("the picture of $id", (garment) => {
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

describe("the picture of a test shirt", () => {
  it.each(["blocks", "grid", "stripes", "plain"])("%s is named the way a shop names a T-shirt", (id) => {
    expect(titleOf({ kind: "test-shirt", id })).toMatch(/T-shirt$/);
    expect(titleOf({ kind: "test-shirt", id }).length).toBeLessThan(40);
  });

  it("shows every square in its place and in its own color, on cloth with folds", async () => {
    const sent = await decodeRaster((await garmentInput(shirt)).bytes, 1536);
    const plate = await readPlate(new Uint8Array(await readFile("assets/plates/tee-flat.plate")));
    const colorAt = (i: number): Oklab => rgbToOklab(sent.data[i * 4]!, sent.data[i * 4 + 1]!, sent.data[i * 4 + 2]!);
    for (const { id, color, rect } of createDesign("blocks").marks) {
      // A corner of the square, so the number in the middle is out of the way.
      const [x, y] = [rect.x + rect.w * 0.14, rect.y + rect.h * 0.16];
      let [best, at] = [Infinity, 0];
      for (let i = 0; i < plate.u.length; i++) {
        const off = plate.part[i] === 1 ? Math.hypot(plate.u[i]! / 16 - x, plate.v[i]! / 16 - y) : Infinity;
        if (off < best) [best, at] = [off, i];
      }
      const seen = colorAt(at);
      const nearest = COLOR_KEYS.toSorted((a, b) => dyeDistance(seen, COLOR_LAB[a]) - dyeDistance(seen, COLOR_LAB[b]))[0];
      expect(nearest, id).toBe(color);
    }
    const greens = new Set<number>();
    for (let y = 230; y < 270; y++) for (let x = 330; x < 690; x++) greens.add(sent.data[(y * sent.width + x) * 4 + 1]!);
    expect(greens.size).toBeGreaterThan(8);
  });

  it("keeps the picture and title of the first edition, which saved try-ons were bought with", async () => {
    const [first, now] = await Promise.all([garmentInput(shirt, "1"), garmentInput(shirt)]);
    expect(first.hash).toBe("4b0435fb7cd002fc568fadb954367a9cf29d703e81ab39a1e281a4410cc3a868");
    expect(now.hash).not.toBe(first.hash);
    expect(titleOf(shirt, "1")).toBe("White short-sleeve T-shirt printed with a grid of large numbered colored squares");
  });
});
