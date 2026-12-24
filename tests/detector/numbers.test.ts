/** An engine can keep every square and still redraw the number in it. Seen on the first real try-ons: 2 became 8. */
import { describe, expect, it } from "vitest";
import type { Finding } from "@/core/domain";
import { readTestShirt } from "@/core/detector/read-shirt";
import { createRaster, type Raster } from "@/core/image/raster";
import { hexToRgb } from "@/core/image/color";
import { createDesign, PALETTE, type Mark } from "@/core/shirt/design";
import { digitRects } from "@/core/shirt/digits";
import { CALM } from "@/sim/changes";
import { MANNEQUINS } from "@/sim/people";
import { renderShirtTryOn } from "@/sim/render";

const design = createDesign("blocks");

/** Twice the usual size, so the squares are as large as in a real result. */
function doubled(image: Raster): Raster {
  const out = createRaster(image.width * 2, image.height * 2);
  for (let y = 0; y < out.height; y++) for (let x = 0; x < out.width; x++) {
    const from = ((y >> 1) * image.width + (x >> 1)) * 4;
    out.data.set(image.data.subarray(from, from + 4), (y * out.width + x) * 4);
  }
  return out;
}

/** Paints another number into squares of a finished picture. */
function repaint(image: Raster, changes: Record<number, number>): Raster {
  const reading = readTestShirt(image, design);
  const out: Raster = { ...image, data: new Uint8ClampedArray(image.data) };
  for (const [printed, now] of Object.entries(changes)) {
    const mark: Mark = design.marks.find((m) => m.number === Number(printed))!;
    const [tl, tr, br, bl] = reading.marks.find((m) => m.id === mark.id)!.quad!;
    const rects = digitRects(now, { x: 0, y: 0, w: 1, h: 1 });
    const [dye, ink] = [hexToRgb(PALETTE[mark.color]), mark.color === "yellow" ? [20, 18, 26] : [250, 250, 250]];
    for (let j = 0; j < 160; j++) for (let i = 0; i < 160; i++) {
      const [u, v] = [0.14 + (0.72 * (i + 0.5)) / 160, 0.24 + (0.52 * (j + 0.5)) / 160];
      const x = Math.floor((tl.x * (1 - u) + tr.x * u) * (1 - v) + (bl.x * (1 - u) + br.x * u) * v);
      const y = Math.floor((tl.y * (1 - u) + tr.y * u) * (1 - v) + (bl.y * (1 - u) + br.y * u) * v);
      const color = rects.some((r) => u >= r.x && u < r.x + r.w && v >= r.y && v < r.y + r.h) ? ink : dye;
      out.data.set(color, (y * out.width + x) * 4);
    }
  }
  return out;
}

const honest = doubled(renderShirtTryOn(MANNEQUINS[1]!, design, { lies: [], harmless: CALM, seed: 2 }).image);
const numbers = (image: Raster): Finding => readTestShirt(image, design).findings.find((f) => f.check === "numbers")!;

describe("the small numbers", () => {
  it("raise no alarm when they are what we printed", () => {
    expect(numbers(honest)).toMatchObject({ outcome: "ok", headline: "The small numbers are still readable." });
  });

  it("name each number that became another one, though most of its ink is the same", () => {
    const found = numbers(repaint(honest, { 2: 8, 25: 26, 22: 28 }));
    expect(found).toMatchObject({ outcome: "changed", severity: "major", headline: "3 numbers changed." });
    for (const pair of ["2 became 8", "22 became 28", "25 became 26"]) expect(found.because).toContain(pair);
    expect(found.marks).toHaveLength(3);
  });

  it("report a single changed number", () => {
    expect(numbers(repaint(honest, { 16: 12 }))).toMatchObject({ outcome: "changed", severity: "minor", headline: "1 number changed." });
  });

  it("say so when the squares are too small to tell similar digits apart", () => {
    const small = numbers(renderShirtTryOn(MANNEQUINS[1]!, design, { lies: [], harmless: CALM, seed: 2 }).image);
    expect(small.outcome).toBe("ok");
    expect(small.because).toContain("too small here to tell a 9 from a 5");
  });
});
