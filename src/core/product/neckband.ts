/**
 * The neckband is a thin strip, so a wrong one hardly moves the garment's average color. A shopper still sees it at once.
 * The neck itself looks the same as in the photo. We walk down until the picture differs, find the edge there, and read
 * the strip just under it.
 */
import { linearToOklab, type Oklab } from "../image/color";
import { median, type Raster } from "../image/raster";
import { divide, pixelAt } from "../detector/light";
import type { Quad, Point } from "../domain";
import { BODY } from "../shirt/design";
import { NECK } from "../shirt/shapes";
import type { Calibration } from "./calibrate";
import { drawnSheet, dyeDistance, labsOf, middle } from "./flatten";

/** Height of the band on the drawings, in garment units, and the middle of it below the front of the neck. */
const BAND = { height: 26, middle: 207 } as const;
/** Color step from neck to fabric. Tan skin and a grey band differ little. */
const EDGE = 5;
/** Color difference from the photo at which the neck ends. A chin's shadow is in both pictures, so it does not count. */
const NEW = 5;
/** Bands sit in the chin's shade, so a darker version of the dye is still the dye. */
const SHADES = [1.03, 1, 0.95, 0.9, 0.85, 0.8];
/** Lines down the neck must agree. Hair, a chain or a tie breaks some of them. */
const LINES = [-60, -48, -36, -24, -12, 0, 12, 24, 36, 48, 60];
const AGREE = 0.6;

export interface Neckband { lab: Oklab; quad: Quad }

export const shadeDistance = (seen: Oklab, dye: Oklab): number => Math.min(...SHADES.map((k) => dyeDistance(seen, { L: dye.L * k, a: dye.a * k, b: dye.b * k })));

/** The band's color on the product drawing. */
export function drawnNeckband(flat: Raster, scale: number): Oklab | null {
  const labs = [...labsOf(drawnSheet(flat, scale, { left: BODY.center - 16, right: BODY.center + 16, top: BAND.middle - 4, bottom: BAND.middle + 4 }))];
  return labs.length ? middle(labs) : null;
}

export function readNeckband(image: Raster, before: Raster, cal: Calibration): Neckband | null {
  const light = cal.light(BODY.center, 300);
  const [top, bottom] = [cal.at(BODY.center, NECK.y), cal.at(BODY.center, 330)];
  const unit = (bottom.y - top.y) / (330 - NECK.y);
  const height = BAND.height * unit;
  if (height < 5) return null;
  const labOf = (picture: Raster, x: number, y: number): Oklab | null => {
    const c = [-1, 0, 1].map((dx) => pixelAt(picture, x + dx, y));
    if (c.some((v) => v === null)) return null;
    return linearToOklab(...divide([0, 1, 2].map((i) => c.reduce((s, v) => s + v![i]!, 0) / 3) as unknown as Parameters<typeof divide>[0], light));
  };
  const read = LINES.flatMap((dx) => {
    const x = cal.at(BODY.center + dx, 260).x;
    const rows = Array.from({ length: Math.round(bottom.y - top.y) }, (_, i) => top.y + i);
    const [labs, old] = [image, before].map((picture) => rows.map((y) => labOf(picture, x, y)).filter((l): l is Oklab => l !== null)) as [Oklab[], Oklab[]];
    if (labs.length < rows.length || old.length < rows.length) return [];
    const reach = Math.max(2, Math.round(height * 0.25));
    const differs = labs.findIndex((_, i) => i + 4 <= labs.length && [0, 1, 2, 3].every((k) => dyeDistance(labs[i + k]!, old[i + k]!) >= NEW));
    if (differs < 0) return [];
    const step = (i: number): number => dyeDistance(middle(labs.slice(i - 2 * reach, i - reach + 1)), middle(labs.slice(i + reach, i + 2 * reach + 1)));
    for (let i = Math.max(2 * reach, differs - 2 * reach); i + 2 * reach < labs.length; i++) {
      if (step(i) < EDGE) continue;
      // The step grows until the window sits on the edge itself.
      let at = i;
      while (at + 1 + 2 * reach < labs.length && step(at + 1) > step(at)) at++;
      const strip = labs.slice(Math.round(at + height * 0.25), Math.round(at + height * 0.7));
      return strip.length ? [{ edge: { x, y: top.y + at }, lab: middle(strip) }] : [];
    }
    return [];
  });
  if (read.length < LINES.length * AGREE) return null;
  const lab = middle(read.map((r) => r.lab));
  if (read.filter((r) => dyeDistance(r.lab, lab) < 6).length < LINES.length * AGREE) return null;
  const y = median(read.map((r) => r.edge.y));
  const corner = (x: number, dy: number): Point => ({ x, y: y + dy });
  const [left, right] = [cal.at(NECK.left - 10, 260).x, cal.at(NECK.right + 10, 260).x];
  return { lab, quad: [corner(left, -height * 2.6), corner(right, -height * 2.6), corner(right, height * 1.4), corner(left, height * 1.4)] };
}
