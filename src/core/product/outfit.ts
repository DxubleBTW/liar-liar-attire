/** Did the engine leave the rest of the outfit alone? We compare everything below the garment with the original photo. */
import type { Finding } from "../domain";
import { PATCHES, patchValue, sameSurface } from "../image/patches";
import { clamp, median, type Raster } from "../image/raster";
import { BODY } from "../shirt/design";
import type { Calibration } from "./calibrate";

/** Percent of the area below the garment. Shoes alone are about 10. */
export const OUTFIT_TOLERANCE = 8;
/** Garment units below the hem that belong to the hem's edge and its shadow. */
const CLEARANCE = 60;
/** The old top may have ended lower. What was under it has to be invented, so we skip it, but no further than this. */
const OLD_TOP = 350;
/** Channel difference between two blurred patches. */
const DIFFERENT = 28;
/** A person in full view has about 200 patches below a top. A sliver of waistband is too little to judge an outfit by. */
const MIN_PATCHES = 40;

/** `hemY` is where the garment ends in the preview, in garment units. */
export function judgeOutfit(image: Raster, before: Raster, cal: Calibration, hemY: number): Omit<Finding, "check" | "unit" | "marks"> {
  const base = { expected: 0, tolerance: OUTFIT_TOLERANCE, regions: [] };
  const [left, right] = [cal.at(BODY.left, hemY).x, cal.at(BODY.right, hemY).x].map((x) => (x / image.width) * PATCHES.cols);
  const rowOf = (gy: number): number => (cal.at(BODY.center, gy).y / image.height) * PATCHES.rows;
  const [top, oldEnd] = [rowOf(hemY + CLEARANCE), rowOf(hemY + OLD_TOP)];
  const oldTop = sameSurface(before, [0.3, 0.45, 0.6].flatMap((share) => [-120, 120].flatMap((dx) => {
    const at = cal.at(BODY.center + dx, BODY.shoulderY + share * (hemY - BODY.shoulderY));
    const [x, y] = [Math.floor((at.x / image.width) * PATCHES.cols), Math.floor((at.y / image.height) * PATCHES.rows)];
    return x >= 0 && y >= 0 && x < PATCHES.cols && y < PATCHES.rows ? [[x, y] as const] : [];
  })), Math.floor(oldEnd));
  const difference = (a: readonly number[], b: readonly number[], shift: readonly number[]): number => Math.max(...a.map((v, i) => Math.abs(v - b[i]! - shift[i]!)));
  const none = [0, 0, 0];
  const cells: { x: number; y: number; changed: boolean }[] = [];
  for (let y = Math.max(0, Math.ceil(top)); y < PATCHES.rows - 1; y++) {
    const walls = [0, 1, PATCHES.cols - 2, PATCHES.cols - 1];
    const wall = (from: Raster): number[] => none.map((_, c) => median(walls.map((x) => patchValue(from, x, y, c))));
    const [wallNow, wallThen] = [wall(image), wall(before)];
    const light = wallNow.map((v, i) => v - wallThen[i]!);
    for (let x = Math.max(2, Math.floor(left!)); x < Math.min(PATCHES.cols - 2, right!); x++) {
      // The edge of the old top counts as covered too.
      if (oldTop[y]![x] || oldTop[y - 1]?.[x]) continue;
      const [now, then] = [image, before].map((from) => none.map((_, c) => patchValue(from, x, y, c)));
      // Only the person counts. Bare wall that stayed bare wall says nothing about the outfit.
      if (difference(now!, wallNow, none) < DIFFERENT && difference(then!, wallThen, none) < DIFFERENT) continue;
      cells.push({ x, y, changed: difference(now!, then!, light) > DIFFERENT });
    }
  }
  if (cells.length < MIN_PATCHES) {
    return { ...base, outcome: "ok", severity: "none", headline: "Hardly any other clothes are in view.", because: "The photo ends near the garment's hem, so there is too little below it to compare.", measured: 0, confidence: 0.6 };
  }
  const changed = cells.filter((c) => c.changed);
  const share = (100 * changed.length) / cells.length;
  if (share <= OUTFIT_TOLERANCE) {
    return { ...base, outcome: "ok", severity: "none", headline: "The rest of the outfit stayed the same.", because: "Everything below the garment matches the original photo.", measured: share, confidence: clamp(1 - share / (2 * OUTFIT_TOLERANCE), 0.5, 0.95) };
  }
  const [w, h] = [image.width / PATCHES.cols, image.height / PATCHES.rows];
  const [xs, ys] = [changed.map((c) => c.x), changed.map((c) => c.y)];
  const [l, r, t, b] = [Math.min(...xs) * w, (Math.max(...xs) + 1) * w, Math.min(...ys) * h, (Math.max(...ys) + 1) * h];
  return {
    ...base, outcome: "changed", severity: "minor", headline: "The preview also changed the other clothes.",
    because: `${share.toFixed(0)} percent of what is below the garment, such as trousers or shoes, no longer matches the original photo.`,
    measured: share, confidence: clamp(0.5 + share / 200, 0, 0.95), regions: [[{ x: l, y: t }, { x: r, y: t }, { x: r, y: b }, { x: l, y: b }]],
  };
}
