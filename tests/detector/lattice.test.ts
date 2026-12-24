import { describe, expect, it } from "vitest";
import { buildLattice } from "@/core/detector/lattice";
import type { Blob } from "@/core/detector/segment";
import { createDesign } from "@/core/shirt/design";

const design = createDesign("blocks");
const square = (x: number, y: number, w: number, h = 62): Blob => {
  const quad = [{ x: x - w / 2, y: y - h / 2 }, { x: x + w / 2, y: y - h / 2 }, { x: x + w / 2, y: y + h / 2 }, { x: x - w / 2, y: y + h / 2 }] as Blob["quad"];
  return { center: { x, y }, across: { x: w, y: 0 }, down: { x: 0, y: h }, quad, area: w * h, dark: false } as Blob;
};

describe("filing squares into rows and columns", () => {
  // Centers and widths measured on our first photo of a real person, who stood a little turned.
  it("follows a print around a turned body, where one column is much wider than the next", () => {
    const rows = [
      [[303, 51], [378, 58], [457, 56], [525, 40]], [[301, 48], [375, 57], [452, 53], [520, 41]], [[299, 46], [372, 58], [448, 50], [513, 37]],
      [[299, 42], [369, 58], [442, 46], [504, 34]], [[298, 35], [366, 58], [438, 41], [499, 38]], [[297, 33], [364, 59], [433, 35], [492, 34]], [[295, 29], [361, 60], [428, 31], [486, 30]],
    ] as const;
    const blobs = rows.map((row, r) => row.map(([x, w]) => square(x, 727 + r * 84, w)));
    const cells = buildLattice(blobs.flat(), design);
    expect(cells).toHaveLength(28);
    const origin = { row: Math.min(...cells.map((c) => c.row)), col: Math.min(...cells.map((c) => c.col)) };
    for (const c of cells) expect(blobs[c.row - origin.row]?.[c.col - origin.col], `row ${c.row} column ${c.col}`).toBe(c.blob);
  });
});
