/**
 * The numbered test shirt, worn by the same person in the same light, is a ruler and a color card for that person.
 * It says where each point of a garment lands on this body, and what white looks like there.
 */
import type { Reading } from "../domain";
import type { Rgb } from "../image/color";
import type { Point } from "../domain";
import type { Raster } from "../image/raster";
import type { ShirtDesign } from "../shirt/design";
import { locate } from "../detector/locate";
import { lightNear, readMarks } from "../detector/marks";
import { THRESHOLDS as T } from "../detector/thresholds";

export interface Calibration {
  /** Garment units to picture pixels. Straight lines beyond the printed squares. */
  at(gx: number, gy: number): Point;
  light(gx: number, gy: number): Rgb;
  /** True when something in front of the body covers this point, such as an arm. */
  covered(gx: number, gy: number): boolean;
  /** The part of the garment the printed squares span, where the ruler is most exact. */
  span: { left: number; right: number; top: number; bottom: number };
  /** Checks the test shirt itself failed on this person. A bent ruler must not measure anything. */
  bent: { shape: boolean; color: boolean };
  widthChange?: number;
  image: Raster;
}

export function calibrate(image: Raster, design: ShirtDesign, reading: Reading): Calibration | null {
  const found = locate(image, design, T.minMarksFound);
  if (!found || found.alignment.mirrored || found.byShapeOnly) return null;
  // A shirt drawn as a skirt measures the wrong part of the body.
  if (reading.findings.some((f) => f.check === "place" && f.outcome === "changed")) return null;
  const { surface, alignment, cells } = found;
  const marks = readMarks(image, design, found).results;
  const failed = (check: string): boolean => reading.findings.some((f) => f.check === check && f.outcome === "changed" && f.severity === "major");
  const rows = cells.map((c) => c.row);
  const cols = cells.map((c) => c.col);
  const box = { r0: Math.min(...rows), r1: Math.max(...rows), c0: Math.min(...cols), c1: Math.max(...cols) };
  if (box.c1 - box.c0 < 2 || box.r1 - box.r0 < 2) return null;
  const place = (gx: number, gy: number): { row: number; col: number } => ({
    row: (gy - design.originY) / design.pitchY - alignment.rowOffset,
    col: (gx - design.originX) / design.pitchX - alignment.colOffset,
  });
  return {
    image,
    at(gx, gy) {
      const { row, col } = place(gx, gy);
      const r = Math.min(box.r1 + 0.3, Math.max(box.r0 - 0.3, row));
      const c = Math.min(box.c1 + 0.3, Math.max(box.c0 - 0.3, col));
      const p = surface.at(c, r);
      if (r === row && c === col) return p;
      const { perCol, perRow } = surface.slope(c, r);
      return { x: p.x + perCol.x * (col - c) + perRow.x * (row - r), y: p.y + perCol.y * (col - c) + perRow.y * (row - r) };
    },
    light(gx, gy) {
      const { row, col } = place(gx, gy);
      return lightNear(cells, row, col, found.light);
    },
    covered(gx, gy) {
      const row = Math.round((gy - design.originY) / design.pitchY);
      const col = Math.round((gx - design.originX) / design.pitchX);
      return marks.some((m) => m.state === "hidden" && m.mark.row === row && m.mark.col === col);
    },
    span: {
      left: design.originX - design.pitchX * 0.4,
      right: design.originX + (design.cols - 0.6) * design.pitchX,
      top: design.originY - design.pitchY * 0.5,
      bottom: design.originY + (design.rows - 0.5) * design.pitchY,
    },
    widthChange: reading.findings.find(f => f.check === "width")?.measured ?? 0,
    bent: { shape: failed("print") || failed("order") || failed("width"), color: failed("color") },
  };
}
