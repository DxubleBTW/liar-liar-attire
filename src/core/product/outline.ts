/** Where the garment ends: at the hem, and left and right against the background. */
import { linearToOklab, type Oklab } from "../image/color";
import { median, type Raster } from "../image/raster";
import type { Point } from "../domain";
import { divide, pixelAt } from "../detector/light";
import type { Calibration } from "./calibrate";
import { BODY } from "../shirt/design";
import { dyeDistance, type Dye } from "./flatten";

const nearest = (lab: Oklab, dyes: readonly { lab: Oklab }[]): number => Math.min(...dyes.map((d) => dyeDistance(lab, d.lab)));

export interface HemWalk { gx: number; endsAt: number | null; why: "found" | "picture-edge" | "same-color" | "unclear" }

/** What the person wears below, read from their photo well under any top. */
export function trousersOf(before: Raster, cal: Calibration): Oklab | null {
  const seen = [-60, -30, 30, 60].flatMap((dx) => [130, 170, 210, 250].flatMap((dy) => {
    const p = cal.at(BODY.center + dx, BODY.hemY + dy);
    const c = pixelAt(before, p.x, p.y);
    return c ? [linearToOklab(...divide(c, cal.light(BODY.center + dx, BODY.hemY)))] : [];
  }));
  if (seen.length < 8) return null;
  const lab: Oklab = { L: median(seen.map((l) => l.L)), a: median(seen.map((l) => l.a)), b: median(seen.map((l) => l.b)) };
  return median(seen.map((l) => dyeDistance(l, lab))) < 5 ? lab : null;
}

/**
 * Walks down the garment. Above the hem the picture shows the garment's own colors. Below it, it shows what the photo
 * showed before, or more of the trousers where the old top used to be. The hem is where one gives way to the other.
 */
export function walkToHem(image: Raster, before: Raster, cal: Calibration, dyes: readonly Dye[], gx: number, hemY: number, below: Oklab | null): HemWalk {
  const from = hemY * 0.62;
  const until = hemY + 420;
  const step = 5;
  const votes: number[] = [];
  let ended = false;
  for (let gy = from; gy <= until; gy += step) {
    const p = cal.at(gx, gy);
    const light = cal.light(gx, gy);
    const now = pixelAt(image, p.x, p.y);
    const then = pixelAt(before, p.x, p.y);
    if (!now || !then) {
      ended = true;
      break;
    }
    const lab = linearToOklab(...divide(now, light));
    const old = linearToOklab(...divide(then, light));
    const [own, other] = [nearest(lab, dyes), Math.min(dyeDistance(lab, old), below ? dyeDistance(lab, below) : Infinity)];
    // Clear votes count fully. When both explain the pixel equally well, it says nothing.
    votes.push(Math.max(-1, Math.min(1, (other - own) / 6)));
  }
  let sum = -votes.reduce((a, b) => a + b, 0);
  let best = { sum, at: 0 };
  votes.forEach((v, i) => {
    sum += 2 * v;
    if (sum > best.sum) best = { sum, at: i + 1 };
  });
  if (best.at >= votes.length - 4) return { gx, endsAt: null, why: ended ? "picture-edge" : "unclear" };
  const after = votes.slice(best.at, best.at + 24);
  if (after.reduce((a, b) => a + b, 0) / after.length > -0.35) return { gx, endsAt: null, why: "same-color" };
  return { gx, endsAt: from + best.at * step, why: "found" };
}

/** Color units between fabric and wall before we trust an edge. The photo itself shows the wall at every point, so little is enough. */
const CLEAR = 3.5;

export interface Width { left: number; right: number; y: number }

/**
 * Left and right edge of the clothed torso on one line of the picture. Starts at the middle and stops where the
 * background or bare arm explains the picture better than the garment does.
 */
export function widthAt(image: Raster, before: Raster, center: Point, dyes: readonly Dye[], light: Parameters<typeof divide>[1], reach: number): Width | null {
  const y = Math.round(center.y);
  const lab = (from: Raster, x: number): Oklab | null => {
    const colors = [-1, 0, 1].map((d) => pixelAt(from, x, y + d)).filter((c): c is NonNullable<typeof c> => c !== null);
    return colors.length < 3 ? null : linearToOklab(...divide([0, 1, 2].map((i) => colors.reduce((s, c) => s + c[i]!, 0) / 3) as unknown as Parameters<typeof divide>[0], light));
  };
  const rim = Math.max(3, Math.round(image.width * 0.04));
  const backdrop = [1, image.width - 2 - rim].flatMap((x0) => Array.from({ length: rim }, (_, i) => lab(before, x0 + i))).filter((l): l is Oklab => l !== null);
  if (backdrop.length < rim) return null;
  const back: Oklab = { L: median(backdrop.map((l) => l.L)), a: median(backdrop.map((l) => l.a)), b: median(backdrop.map((l) => l.b)) };
  // Pale fabric on a pale wall has no edge we can trust. Skip this line unless enough of it is a clearly different color.
  const local = Array.from({ length: 41 }, (_, i) => lab(image, center.x + ((i - 20) / 20) * reach * 0.28)).filter((l): l is Oklab => l !== null);
  const distinct = dyes.filter((d) => dyeDistance(d.lab, back) >= CLEAR);
  const clear = local.filter((l) => dyeDistance(l, back) >= CLEAR).length / Math.max(1, local.length);
  if (distinct.length === 0 || clear < 0.45) return null;
  const patience = reach * (clear > 0.9 ? 0.05 : 0.1);
  const tee = lab(before, center.x);
  const edge = (dir: 1 | -1): number | null => {
    let last = 0;
    let misses = 0;
    let vague = 0;
    for (let d = 0; d < reach; d++) {
      const x = center.x + dir * d;
      const now = lab(image, x);
      const then = lab(before, x);
      if (!now || !then) return null;
      const own = nearest(now, distinct);
      // The old photo only speaks for the outside where it does not show the old top.
      const outside = Math.min(dyeDistance(now, back), tee && dyeDistance(then, tee) > 9 ? dyeDistance(now, then) : Infinity);
      if (own <= outside) {
        last = d;
        misses = 0;
        vague = 0;
        continue;
      }
      if (nearest(now, dyes) <= outside + 1.5) vague++;
      // Pale fabric beside a pale wall: this could be either, so this line proves nothing.
      if (++misses > patience) return vague > misses * 0.4 ? null : center.x + dir * last;
    }
    return null;
  };
  const [left, right] = [edge(-1), edge(1)];
  return left === null || right === null ? null : { left, right, y };
}
