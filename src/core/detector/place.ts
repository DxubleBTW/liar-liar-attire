/**
 * Is the test shirt worn where a shirt goes? An engine can draw a perfect print and hang it from the waist as a skirt.
 * The print tells us where the shoulders of the shirt are, the original photo where the person's are.
 */
import type { Finding, Point } from "../domain";
import { linearToOklab, type Oklab, type Rgb } from "../image/color";
import { clamp, type Raster } from "../image/raster";
import { PATCHES, sameSurface } from "../image/patches";
import { divide, pixelAt } from "./light";

/** A point between the collar and the first printed row, and the light that falls there. */
export interface ChestPoint { at: Point; light: Rgb }

export interface Worn {
  chest: readonly ChestPoint[];
  /** The same, but from side to side and only well above the print, where a worn shirt always shows some white. */
  upper: readonly ChestPoint[];
  /** Where the print says the shoulders of the shirt are. */
  shoulders: Point;
  /** Shoulder to hem in pixels. */
  length: number;
}

/** Percent of the shirt's length that its shoulders may sit below the person's. Honest shirts stay within 16, the first two skirts were at 57 and 67. */
export const PLACE_TOLERANCE = 35;
/** Too few points mean the photo is cut off there. */
const MIN_POINTS = 12;
/** The share of the upper chest that must show the old top, unchanged, before we say so without the shoulders. Hair leaves the middle white, a skirt leaves nothing white. */
export const OLD_TOP_SHARE = 0.85;
/** How far a color may move, in hundredths of OKLab, and still be the same spot of the same photo. */
const SAME_SPOT = 9;
const isFabric = (lab: Oklab): boolean => lab.L > 0.78 && Math.hypot(lab.a, lab.b) < 0.05;

/** Rows of head and neck there must be above the shoulders. */
const HEAD_ROWS = 3;

/** The height at which the photo widens from neck to shoulders, following the body and not raised arms. Null when we cannot tell the person from the wall. */
export function shouldersOf(photo: Raster, centerX: number): number | null {
  const middle = clamp(Math.floor((centerX / photo.width) * PATCHES.cols), 2, PATCHES.cols - 3);
  // What we cannot reach from the edges is the person.
  const wall = sameSurface(photo, [[0, 0], [PATCHES.cols - 1, 0]]);
  // A head may lean, so any part of the person near the middle counts. Raised arms are further out.
  const widths = wall.map((row) => Math.max(...[-3, -2, -1, 0, 1, 2, 3].map((off) => {
    const start = clamp(middle + off, 0, PATCHES.cols - 1);
    if (row[start]) return 0;
    let [left, right] = [start, start];
    while (left > 0 && !row[left - 1]) left--;
    while (right < PATCHES.cols - 1 && !row[right + 1]) right++;
    return right - left + 1;
  })));
  const row = widths.findIndex((w) => w >= Math.max(6, Math.max(...widths) * 0.6));
  const above = widths.slice(0, Math.max(0, row)).filter((w) => w > 0).length;
  return above < HEAD_ROWS ? null : ((row + 0.5) / PATCHES.rows) * photo.height;
}

/** How much of the upper chest is not the white shirt but looks just as it did in the photo that went in. */
export function oldTopShare(image: Raster, before: Raster, upper: readonly ChestPoint[]): number {
  const spots = upper.flatMap(({ at, light }) => {
    const [now, then] = [pixelAt(image, at.x, at.y), pixelAt(before, at.x, at.y)];
    if (!now || !then) return [];
    const [a, b] = [linearToOklab(...divide(now, light)), linearToOklab(...divide(then, light))];
    return [!isFabric(a) && 100 * Math.hypot(a.L - b.L, a.a - b.a, a.b - b.b) < SAME_SPOT];
  });
  return spots.length < MIN_POINTS ? 0 : spots.filter(Boolean).length / spots.length;
}

/** `before` is the photo that went in, at the same size, or null. */
export function judgePlace(image: Raster, before: Raster | null, worn: Worn | null): Omit<Finding, "check" | "unit" | "marks"> {
  const base = { expected: 0, tolerance: PLACE_TOLERANCE, regions: [] };
  const cannot = (because: string): ReturnType<typeof judgePlace> => ({ ...base, outcome: "unchecked", severity: "none", headline: "We could not check where the shirt sits.", because, measured: null, confidence: 0 });
  const fabric = (worn?.chest ?? []).flatMap(({ at, light }) => {
    const now = pixelAt(image, at.x, at.y);
    return now ? [isFabric(linearToOklab(...divide(now, light)))] : [];
  });
  if (!worn || fabric.length < MIN_POINTS) return cannot("The part of the shirt above the print is not in the picture.");
  const same = before && before.width === image.width && before.height === image.height ? before : null;
  if (!same) return cannot("This needs the original photo at the same size.");
  const shoulders = shouldersOf(same, worn.shoulders.x);
  const old = oldTopShare(image, same, worn.upper);
  // In a busy room we cannot find the shoulders, but a chest that never changed tells us enough.
  if (shoulders === null && old >= OLD_TOP_SHARE) {
    return {
      ...base, outcome: "changed", severity: "major", headline: "The shirt is not worn as a shirt.",
      because: "The chest still shows the old top, just as in the original photo, so the shirt hangs lower on the body.",
      measured: null, confidence: clamp(old, 0, 0.95),
    };
  }
  if (shoulders === null) return cannot("We could not find the shoulders in the original photo. A plain wall behind the person helps.");
  const drop = (100 * (worn.shoulders.y - shoulders)) / worn.length;
  if (drop > PLACE_TOLERANCE) {
    return {
      ...base, outcome: "changed", severity: "major", headline: "The shirt is not worn as a shirt.",
      because: `Its shoulders sit ${drop.toFixed(0)} percent of a shirt below the person's shoulders, so it hangs from the waist like a skirt.`,
      measured: drop, confidence: clamp(0.6 + (drop - PLACE_TOLERANCE) / 100, 0, 0.95),
    };
  }
  const share = fabric.filter(Boolean).length / fabric.length;
  if (share < 0.6) return cannot("Something covers the chest of the shirt, such as hair or an arm.");
  return { ...base, outcome: "ok", severity: "none", headline: "The shirt is worn on the upper body.", because: "Its shoulders sit at the person's shoulders, and the white chest is in view.", measured: Math.max(0, drop), confidence: clamp(share, 0, 0.95) };
}
