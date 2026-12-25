/** Where the garment ends: at the hem, and left and right against the background. */
import { linearToOklab, type Oklab } from "../image/color";
import { median, type Raster } from "../image/raster";
import type { Point } from "../domain";
import { divide, pixelAt } from "../detector/light";
import type { Calibration } from "./calibrate";
import { BODY } from "../shirt/design";
import { dyeDistance, type Dye } from "./flatten";

const nearest = (lab: Oklab, dyes: readonly { lab: Oklab }[]): number => Math.min(...dyes.map((d) => dyeDistance(lab, d.lab)));

/** Fabric turns away from the light at the sides, so there a dye may be up to this much darker (as a share of its OKLab length). */
const SHADES = [1.02, 0.97, 0.92, 0.87, 0.82, 0.77];
const nearestShade = (lab: Oklab, dyes: readonly { lab: Oklab }[]): number =>
  Math.min(...dyes.flatMap((d) => SHADES.map((k) => dyeDistance(lab, { L: d.lab.L * k, a: d.lab.a * k, b: d.lab.b * k }))));

export interface HemWalk { gx: number; endsAt: number | null; why: "found" | "picture-edge" | "same-color" | "unclear" }

/** What the person wears below, read from a picture well under any top. */
export function trousersOf(picture: Raster, cal: Calibration): Oklab | null {
  const seen = [-60, -30, 30, 60].flatMap((dx) => [130, 170, 210, 250].flatMap((dy) => {
    const p = cal.at(BODY.center + dx, BODY.hemY + dy);
    const c = pixelAt(picture, p.x, p.y);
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
export function walkToHem(image: Raster, before: Raster, cal: Calibration, dyes: readonly Dye[], gx: number, hemY: number, below: readonly Oklab[]): HemWalk {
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
    const [own, other] = [nearest(lab, dyes), Math.min(dyeDistance(lab, old), ...below.map((b) => dyeDistance(lab, b)))];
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

/** This close to the wall's color we call it wall. Shaded fabric passes through that color too, but only for a few pixels. */
const WALL = 2.2;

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
  const typical = (labs: readonly Oklab[]): Oklab => ({ L: median(labs.map((l) => l.L)), a: median(labs.map((l) => l.a)), b: median(labs.map((l) => l.b)) });
  const [wallLeft, wallRight] = [1, image.width - 2 - rim].map((x0) => Array.from({ length: rim }, (_, i) => lab(before, x0 + i)).filter((l): l is Oklab => l !== null));
  if (!wallLeft?.length || !wallRight?.length) return null;
  const back = typical([...wallLeft, ...wallRight]);
  const [atLeft, atRight] = [typical(wallLeft), typical(wallRight)];
  // Walls are rarely lit evenly, so the wall behind the shirt is blended from both sides.
  const wallAt = (x: number): Oklab => {
    const t = x / image.width;
    return { L: atLeft.L + (atRight.L - atLeft.L) * t, a: atLeft.a + (atRight.a - atLeft.a) * t, b: atLeft.b + (atRight.b - atLeft.b) * t };
  };
  // Pale fabric on a pale wall has no edge we can trust. Skip this line unless enough of it is a clearly different color.
  const local = Array.from({ length: 41 }, (_, i) => lab(image, center.x + ((i - 20) / 20) * reach * 0.28)).filter((l): l is Oklab => l !== null);
  const distinct = dyes.filter((d) => dyeDistance(d.lab, back) >= CLEAR);
  const clear = local.filter((l) => dyeDistance(l, back) >= CLEAR).length / Math.max(1, local.length);
  if (distinct.length === 0 || clear < 0.45) return null;
  const patience = reach * (clear > 0.9 ? 0.05 : 0.1);
  const tee = lab(before, center.x);
  // An engine that slims a body moves the arms in with it, to where the photo still had the old top. So we also look up
  // what an arm looks like on this line of the photo: neither the old top nor the wall.
  const bare = Array.from({ length: 2 * reach + 1 }, (_, i) => ({ x: center.x + i - reach })).flatMap(({ x }) => {
    const l = lab(before, x);
    return l && tee && dyeDistance(l, tee) > 9 && dyeDistance(l, wallAt(x)) > 9 ? [l] : [];
  });
  const arm = bare.length >= rim ? typical(bare) : null;
  const edge = (dir: 1 | -1): number | null => {
    let last = 0;
    let misses = 0;
    let vague = 0;
    for (let d = 0; d < reach; d++) {
      const x = center.x + dir * d;
      const now = lab(image, x);
      const then = lab(before, x);
      if (!now || !then) return null;
      // Where the old photo shows wall or arm at this very spot, it is the best witness for the outside. Where it shows
      // the old top, only the wall's general color can speak, and shaded fabric may look much like it: that takes more.
      const elsewhere = tee === null || dyeDistance(then, tee) > 9;
      const wall = dyeDistance(now, wallAt(x));
      const skin = arm ? dyeDistance(now, arm) : Infinity;
      const outside = elsewhere ? Math.min(dyeDistance(now, then), wall + 1) : wall < WALL || dyeDistance(now, then) < WALL ? 0 : Math.min(wall, dyeDistance(now, then), skin) + 2;
      const own = nearestShade(now, distinct);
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

/** Up to this color difference two pictures show the same thing. */
const SAME = 2;

/**
 * Left and right edge on one line, found without knowing the fabric's color: walking out from the middle, the shirt ends
 * where the picture goes back to what the photo showed. The old clothes only count when the garment has no such color.
 * A slimmed body leaves wall where the photo had the person, so there we walk back in for as long as we see wall.
 */
export function widthFromPhoto(image: Raster, before: Raster, center: Point, dyes: readonly Dye[], light: Parameters<typeof divide>[1], reach: number): Width | null {
  const y = Math.round(center.y);
  const lab = (from: Raster, x: number): Oklab | null => {
    const colors = [-1, 0, 1].flatMap((dy) => [-1, 0, 1].map((dx) => pixelAt(from, x + dx, y + dy))).filter((c): c is NonNullable<typeof c> => c !== null);
    return colors.length < 9 ? null : linearToOklab(...divide([0, 1, 2].map((i) => colors.reduce((s, c) => s + c[i]!, 0) / 9) as unknown as Parameters<typeof divide>[0], light));
  };
  const run = Math.max(4, Math.round(image.width * 0.006));
  const clothes = lab(before, center.x);
  const alike = clothes !== null && nearest(clothes, dyes) < 9;
  const edge = (dir: 1 | -1): number | null => {
    let same = 0;
    for (let d = Math.round(reach * 0.15); d < reach; d++) {
      const [now, then] = [lab(image, center.x + dir * d), lab(before, center.x + dir * d)];
      if (!now || !then) return null;
      const outside = dyeDistance(now, then) < SAME && !(alike && dyeDistance(then, clothes) < 9);
      same = outside ? same + 1 : 0;
      if (same < run) continue;
      let at = d - run + 1;
      // The old clothes reach right up to this point, in a color the garment has too. It may have ended before them.
      const [inside, worn] = [lab(image, center.x + dir * (at - 4)), lab(before, center.x + dir * (at - 4))];
      if (alike && inside && worn && dyeDistance(inside, worn) < SAME) return null;
      const wall = lab(image, center.x + dir * (d - 1));
      for (let k = at - 1, strange = 0; wall && k > 0 && strange < 3; k--) {
        const [seen, old] = [lab(image, center.x + dir * k), lab(before, center.x + dir * k)];
        // Shaded white fabric can look like wall. Where the photo shows wall as well, the walk out has already decided.
        if (seen && old && dyeDistance(seen, wall) < SAME && dyeDistance(old, wall) > 2 * SAME) [at, strange] = [k, 0];
        else strange++;
      }
      return center.x + dir * at;
    }
    return null;
  };
  const [left, right] = [edge(-1), edge(1)];
  return left === null || right === null ? null : { left, right, y };
}
