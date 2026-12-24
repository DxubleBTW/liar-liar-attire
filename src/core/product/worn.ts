/**
 * Was the top put on at all? An engine can leave the old top on, or hang the new one from the waist as a skirt.
 * Colors and prints say nothing then, so this question comes first. We ask it where only a top can be: on the chest.
 */
import type { Finding } from "../domain";
import type { Raster } from "../image/raster";
import { clamp } from "../image/raster";
import { BODY } from "../shirt/design";
import type { Calibration } from "./calibrate";
import { drawnSheet, dyeDistance, dyesOf, labsOf, wornLab } from "./flatten";
import type { ProductDrawing } from "./read-product";

/** Percent of the chest that may still look like the old top. Honest pictures stayed under 20, the first six real misses were at 71 to 100. */
export const OLD_TOP_TOLERANCE = 45;
/** Color difference at which two points are not the same dye. */
const OTHER_DYE = 9;
/** The part of the chest where the old top and the new one must differ before we can tell them apart. */
const MIN_DISTINCT = 0.2;
/** Share of the area below the hem that must wear the garment's colors before we call it a skirt. */
const SKIRT = 0.2;
const GAP = 20;

export function judgeWorn(image: Raster, before: Raster, cal: Calibration, drawing: ProductDrawing): Omit<Finding, "check" | "unit" | "marks"> {
  const base = { expected: 0, tolerance: OLD_TOP_TOLERANCE, regions: [] };
  const { hemY } = drawing;
  const chest = { left: BODY.center - 150, right: BODY.center + 150, top: 300, bottom: BODY.shoulderY + 0.6 * (hemY - BODY.shoulderY) };
  const dyes = dyesOf([...labsOf(drawnSheet(drawing.flat, drawing.scale, chest))]);
  const points = (top: number, bottom: number): { old: number; now: number; then: number }[] => {
    const out: { old: number; now: number; then: number }[] = [];
    for (let gy = top + GAP / 2; gy < bottom; gy += GAP) for (let gx = chest.left + GAP / 2; gx < chest.right; gx += GAP) {
      if (cal.covered(gx, gy)) continue;
      const [now, then] = [wornLab(image, cal, gx, gy), wornLab(before, cal, gx, gy)];
      if (!now || !then) continue;
      const toGarment = (lab: typeof now): number => Math.min(...dyes.map((dye) => dyeDistance(dye.lab, lab)));
      out.push({ old: dyeDistance(now, then), now: toGarment(now), then: toGarment(then) });
    }
    return out;
  };

  const upper = points(chest.top, chest.bottom);
  if (dyes.length === 0 || upper.length === 0) {
    return { ...base, outcome: "unchecked", severity: "none", headline: "We could not check if the top was put on.", because: "The chest is not in view.", measured: null, confidence: 0 };
  }
  // Where the old top already looked like the new one, nobody can tell which of the two we see.
  const distinct = upper.filter((p) => p.then >= OTHER_DYE);
  if (distinct.length < upper.length * MIN_DISTINCT) {
    return { ...base, outcome: "ok", severity: "none", headline: "The chest shows the garment's own colors.", because: "The top in the original photo has the same colors, so the other checks decide.", measured: null, confidence: 0.5 };
  }
  const share = (100 * distinct.filter((p) => p.old < OTHER_DYE && p.old < p.now).length) / distinct.length;
  if (share <= OLD_TOP_TOLERANCE) {
    return { ...base, outcome: "ok", severity: "none", headline: "The top is on the upper body.", because: "The old top is gone from the chest.", measured: share, confidence: clamp(1 - share / (2 * OLD_TOP_TOLERANCE), 0.5, 0.95) };
  }
  const below = points(hemY + 40, hemY + 400);
  const skirt = below.filter((p) => p.now < OTHER_DYE && p.then >= OTHER_DYE).length > below.length * SKIRT;
  return {
    ...base, outcome: "changed", severity: "major", headline: "The top was not put on.",
    because: skirt ? "The chest still shows the old top, and the new one hangs below it like a skirt." : `${share.toFixed(0)} percent of the chest still shows the top from the original photo.`,
    measured: share, confidence: clamp(0.5 + (share - OLD_TOP_TOLERANCE) / 100, 0, 0.95),
    regions: [[cal.at(chest.left, chest.top), cal.at(chest.right, chest.top), cal.at(chest.right, chest.bottom), cal.at(chest.left, chest.bottom)]],
  };
}
