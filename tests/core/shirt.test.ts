import { describe, expect, it, vi } from "vitest";
import { hexToRgb, rgbToOklab, toOklch } from "@/core/image/color";
import {
  BAKED, BODY, createDesign, DEFAULT_SEED, HEM_BAND, NEUTRAL_STRIP, PALETTE, searchLayout, type DesignId, type InkColor, type ShirtDesign,
} from "@/core/shirt/design";
import { shapesToRaster, shapesToSvg, shirtShapes } from "@/core/shirt/shapes";

const PRINTED: readonly DesignId[] = ["blocks", "grid", "stripes"];
const GRIDS: readonly (readonly [DesignId, number, number])[] = [
  ["blocks", 7, 4],
  ["grid", 10, 6],
];
/** Color-ring sample spots, 12 percent in from each corner of a mark. */
const CORNERS: readonly (readonly [number, number])[] = [[0.12, 0.12], [0.88, 0.12], [0.12, 0.88], [0.88, 0.88]];

const layoutOf = (design: ShirtDesign): InkColor[][] =>
  Array.from({ length: design.rows }, (_, r) => design.marks.filter((m) => m.row === r).sort((a, b) => a.col - b.col).map((m) => m.color));
const letters = (layout: readonly (readonly InkColor[])[]): string[] => layout.map((row) => row.map((c) => c.charAt(0)).join(""));

describe("test shirt layout", () => {
  it("gives identical marks for the same seed, also from a fresh module", async () => {
    const first = searchLayout(7, 4, 11);
    expect(searchLayout(7, 4, 11)).toEqual(first);
    expect(layoutOf(createDesign("blocks", 11))).toEqual(first);
    const marks = createDesign("blocks", 11).marks;
    vi.resetModules();
    const fresh = await import("@/core/shirt/design");
    expect(fresh.createDesign("blocks", 11).marks).toEqual(marks);
    expect(fresh.createDesign("stripes", 11).marks).toEqual(createDesign("stripes", 11).marks);
    expect(searchLayout(7, 4, 12)).not.toEqual(first);
  });

  it.each(GRIDS)("stores the searchLayout answer for %s with the default seed in BAKED", (id, rows, cols) => {
    expect(letters(searchLayout(rows, cols, DEFAULT_SEED))).toEqual(BAKED[`${id}:${DEFAULT_SEED}`]);
    expect(letters(layoutOf(createDesign(id)))).toEqual(BAKED[`${id}:${DEFAULT_SEED}`]);
  }, 120_000);

  it.each(GRIDS)("never gives a %s square the color of any of its 8 neighbors", (id) => {
    for (const seed of [DEFAULT_SEED, 11]) {
      const layout = layoutOf(createDesign(id, seed));
      const clashes: string[] = [];
      layout.forEach((row, r) =>
        row.forEach((color, c) => {
          for (let dr = -1; dr <= 1; dr++) {
            for (let dc = -1; dc <= 1; dc++) {
              if ((dr || dc) && layout[r + dr]?.[c + dc] === color) clashes.push(`seed ${seed} R${r + 1}C${c + 1}`);
            }
          }
        }),
      );
      expect(clashes).toEqual([]);
    }
  }, 120_000);

  it.each(GRIDS)("makes every 2 x 3 patch of %s unique, also against the mirrored patches", (id) => {
    const layout = layoutOf(createDesign(id));
    const patches: { at: string; key: string; mirrored: string }[] = [];
    for (let r = 0; r + 1 < layout.length; r++) {
      for (let c = 0; c + 2 < layout[r]!.length; c++) {
        const top = layout[r]!.slice(c, c + 3);
        const bottom = layout[r + 1]!.slice(c, c + 3);
        const key = [...top, ...bottom].join();
        const mirrored = [...[...top].reverse(), ...[...bottom].reverse()].join();
        patches.push({ at: `R${r + 1}C${c + 1}`, key, mirrored });
      }
    }
    expect(patches.length).toBeGreaterThan(0);
    const clashes: string[] = [];
    patches.forEach((p, i) =>
      patches.forEach((q, j) => {
        if (i === j) return;
        if (p.key === q.key) clashes.push(`${p.at} = ${q.at}`);
        if (p.key === q.mirrored) clashes.push(`${p.at} = mirrored ${q.at}`);
      }),
    );
    expect(clashes).toEqual([]);
  });

  it.each(PRINTED)("keeps every %s mark inside the body, below the neutral strip and above the hem band", (id) => {
    const design = createDesign(id);
    expect(design.marks.length).toBeGreaterThan(0);
    for (const { id: markId, rect } of design.marks) {
      expect({ markId, inside: rect.x >= BODY.left && rect.x + rect.w <= BODY.right }).toEqual({ markId, inside: true });
      expect({ markId, below: rect.y >= NEUTRAL_STRIP.bottom, above: rect.y + rect.h <= HEM_BAND.top }).toEqual({ markId, below: true, above: true });
    }
  });
});

describe("test shirt drawing", () => {
  const n = (v: number): string => String(Math.round(v * 10) / 10);

  it.each(PRINTED)("prints the same %s colors in the SVG and the raster", (id) => {
    const design = createDesign(id);
    const shapes = shirtShapes(design);
    const svg = shapesToSvg(shapes, { title: design.name });
    const scale = 0.5;
    const raster = shapesToRaster(shapes, scale);
    for (const mark of design.marks) {
      const { x, y, w, h } = mark.rect;
      const tag = new RegExp(`<rect x="${n(x)}" y="${n(y)}" width="${n(w)}" height="${n(h)}" fill="(#[0-9a-f]{6})"/>`).exec(svg);
      expect({ id: mark.id, svg: tag?.[1] }).toEqual({ id: mark.id, svg: PALETTE[mark.color] });
      const want = [...hexToRgb(PALETTE[mark.color]), 255];
      for (const [fx, fy] of CORNERS) {
        const px = Math.floor((x + w * fx) * scale);
        const py = Math.floor((y + h * fy) * scale);
        const p = (py * raster.width + px) * 4;
        const got = Array.from(raster.data.subarray(p, p + 4));
        expect({ id: mark.id, close: got.every((v, i) => Math.abs(v - want[i]!) <= 1) }).toEqual({ id: mark.id, close: true });
      }
    }
  });

  it("has no red or orange ink in the palette", () => {
    const warm = Object.entries(PALETTE).filter(([, hex]) => {
      const { C, h } = toOklch(rgbToOklab(...hexToRgb(hex)));
      return C > 0.05 && h >= 15 && h <= 70;
    });
    expect(warm).toEqual([]);
  });
});
