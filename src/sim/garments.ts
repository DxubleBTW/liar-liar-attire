/** Applies print lies to a garment before anyone wears it. */
import { fromLinear, hexToRgb, linearToOklab, oklabToLinear, rgbToOklab, toLinear, toOklch, type Oklab } from "@/core/image/color";
import type { Raster } from "@/core/image/raster";
import { CANVAS, PALETTE, type InkColor, type Rect, type ShirtDesign } from "@/core/shirt/design";
import { printedMarks, shapesToRaster, shirtShapes, withoutSeams, type PrintedMark, type Shape } from "@/core/shirt/shapes";
import type { Lie } from "./changes";

/** A flat garment picture. Transparent outside the garment. */
export interface FlatGarment {
  raster: Raster;
  scale: number;
  /** Box around a printed logo, in garment units, and the fabric under it. Lets a lost-logo lie erase it. */
  logo?: { rect: Rect; fabric: string };
}

export const TEXTURE_SCALE = 0.5;

export type ColorLie = Extract<Lie, { kind: "color-shift" }>;

export function shiftColor(lab: Oklab, lie: ColorLie): Oklab {
  const { L, C, h } = toOklch(lab);
  const turned = ((h + lie.hue) * Math.PI) / 180;
  const chroma = C * lie.chroma;
  return { L: L + lie.light, a: chroma * Math.cos(turned), b: chroma * Math.sin(turned) };
}

export function shiftHex(hex: string, lie: ColorLie): string {
  const rgb = oklabToLinear(shiftColor(rgbToOklab(...hexToRgb(hex)), lie)).map((v) => Math.round(fromLinear(v)));
  return `#${rgb.map((v) => v.toString(16).padStart(2, "0")).join("")}`;
}

/** What each printed place really shows after the lies. Same order as design.marks. */
export function applyPrintLies(design: ShirtDesign, lies: readonly Lie[]): PrintedMark[] {
  let marks = printedMarks(design);
  const rowOf = (m: PrintedMark): number => design.marks.find((d) => d.id === m.id)!.row;
  const copyLook = (from: PrintedMark, onto: PrintedMark): PrintedMark => ({ ...from, rect: onto.rect });
  const at = (row: number, col: number): PrintedMark => marks[row * design.cols + col]!;
  for (const lie of lies) {
    switch (lie.kind) {
      case "blank-row":
        marks = marks.map((m) => (rowOf(m) === lie.row ? { ...m, color: null } : m));
        break;
      case "missing-marks":
        marks = marks.map((m) => (lie.ids.includes(m.id) ? { ...m, color: null } : m));
        break;
      case "closed-up-row":
        marks = marks
          .filter((m) => rowOf(m) !== lie.row)
          .map((m) => (rowOf(m) > lie.row ? { ...m, rect: { ...m.rect, y: m.rect.y - design.pitchY } } : m));
        break;
      case "repeated-row":
        marks = marks.map((m, i) => {
          const row = Math.floor(i / design.cols);
          return row > lie.row ? copyLook(at(row - 1, i % design.cols), m) : m;
        });
        break;
      case "swapped-marks": {
        const a = marks.find((m) => m.id === lie.a)!;
        const b = marks.find((m) => m.id === lie.b)!;
        marks = marks.map((m) => (m.id === a.id ? copyLook(b, a) : m.id === b.id ? copyLook(a, b) : m));
        break;
      }
      case "swapped-rows":
        marks = marks.map((m, i) => {
          const row = Math.floor(i / design.cols);
          const from = row === lie.a ? lie.b : row === lie.b ? lie.a : row;
          return copyLook(at(from, i % design.cols), m);
        });
        break;
      case "mirrored":
        marks = marks.map((m, i) => copyLook(at(Math.floor(i / design.cols), design.cols - 1 - (i % design.cols)), m));
        break;
      case "color-shift":
        marks = marks.map((m) =>
          m.color && (lie.colors === "all" || lie.colors.includes(m.color)) ? { ...m, fill: shiftHex(PALETTE[m.color as InkColor], lie) } : m,
        );
        break;
      default:
        break;
    }
  }
  return marks;
}

/** Ink from the edge of one square to the edge of its neighbor, a little shorter than the squares are. */
function bridge(marks: readonly PrintedMark[], idA: string, idB: string): Shape {
  const [a, b] = [marks.find((m) => m.id === idA)!, marks.find((m) => m.id === idB)!];
  const beside = Math.abs(a.rect.y - b.rect.y) < 1;
  const inset = 0.07 * a.rect.h;
  const rect: Rect = beside
    ? { x: Math.min(a.rect.x, b.rect.x) + a.rect.w - 3, y: a.rect.y + inset, w: Math.abs(a.rect.x - b.rect.x) - a.rect.w + 6, h: a.rect.h - 2 * inset }
    : { x: a.rect.x + inset, y: Math.min(a.rect.y, b.rect.y) + a.rect.h - 3, w: a.rect.w - 2 * inset, h: Math.abs(a.rect.y - b.rect.y) - a.rect.h + 6 };
  return { kind: "rect", rect, fill: PALETTE[a.color ?? "ink"], role: "mark" };
}

export const dressDesign = (design: ShirtDesign, lies: readonly Lie[], { seams = true, scale = TEXTURE_SCALE } = {}): { garment: FlatGarment; printed: PrintedMark[] } => {
  const printed = applyPrintLies(design, lies);
  const joins = lies.flatMap((l) => (l.kind === "joined-marks" ? [bridge(printed, l.a, l.b)] : []));
  const shapes = [...shirtShapes(design, printed), ...joins];
  return { garment: { raster: shapesToRaster(seams ? shapes : withoutSeams(shapes), scale), scale }, printed };
};

/**
 * A try-on that drops the emblem: the logo box becomes plain fabric. Only opaque pixels change, so the garment
 * outline stays the same. Garments without a logo come back untouched.
 */
export function eraseLogo(garment: FlatGarment, lies: readonly Lie[]): FlatGarment {
  const { raster, scale, logo } = garment;
  if (!logo || !lies.some((l) => l.kind === "lost-logo")) return garment;
  const [r, g, b] = hexToRgb(logo.fabric);
  const data = raster.data.slice();
  const x0 = Math.max(0, Math.floor(logo.rect.x * scale));
  const y0 = Math.max(0, Math.floor(logo.rect.y * scale));
  const x1 = Math.min(raster.width, Math.ceil((logo.rect.x + logo.rect.w) * scale));
  const y1 = Math.min(raster.height, Math.ceil((logo.rect.y + logo.rect.h) * scale));
  for (let y = y0; y < y1; y++) {
    for (let x = x0; x < x1; x++) {
      const p = (y * raster.width + x) * 4;
      if (data[p + 3] === 0) continue;
      data[p] = r;
      data[p + 1] = g;
      data[p + 2] = b;
    }
  }
  return { ...garment, raster: { ...raster, data } };
}

/** Color lies for product pictures, where there is no list of marks to repaint. Whites and greys are left alone. */
export function recolor(garment: FlatGarment, lies: readonly Lie[]): FlatGarment {
  const shifts = lies.filter((l): l is ColorLie => l.kind === "color-shift");
  if (shifts.length === 0) return garment;
  const data = garment.raster.data.slice();
  for (let p = 0; p < data.length; p += 4) {
    if (data[p + 3] === 0) continue;
    let lab = linearToOklab(toLinear(data[p]!), toLinear(data[p + 1]!), toLinear(data[p + 2]!));
    if (Math.hypot(lab.a, lab.b) < 0.025) continue;
    for (const lie of shifts) lab = shiftColor(lab, lie);
    const [r, g, b] = oklabToLinear(lab);
    data[p] = fromLinear(r);
    data[p + 1] = fromLinear(g);
    data[p + 2] = fromLinear(b);
  }
  return { raster: { ...garment.raster, data }, scale: garment.scale };
}

/**
 * A photo has seams and edges of its own, and more cloth at the sides than the drawing shows. So the drawn color goes on
 * sideways past the outline. Below the hem nothing is added: that is where a short garment ends.
 */
export function onCloth(garment: FlatGarment): FlatGarment {
  const { width, height } = garment.raster;
  const data = garment.raster.data.slice();
  for (let y = 0; y < height; y++) {
    const row = y * width;
    const solid = (x: number): boolean => data[(row + x) * 4 + 3]! > 250;
    let [from, to] = [0, width - 1];
    while (from < width && !solid(from)) from++;
    while (to > from && !solid(to)) to--;
    if (from >= width) continue;
    const middle = width >> 1;
    let last = -1;
    for (let x = 0; x < width; x++) {
      if (solid(x)) last = x;
      else {
        // The neck opening is filled from its nearest side as well.
        const next = x < from ? from : x > to ? to : x < middle ? last : -1;
        if (next >= 0) data.copyWithin((row + x) * 4, (row + next) * 4, (row + next) * 4 + 4);
      }
    }
    for (let x = to; x >= from; x--) if (!solid(x)) data.copyWithin((row + x) * 4, (row + x + 1) * 4, (row + x + 1) * 4 + 4);
  }
  return { ...garment, raster: { ...garment.raster, data } };
}

/** Reads the flat garment at a print position, smoothed. Returns alpha 0 outside it. */
export function sampleGarment({ raster, scale }: FlatGarment, gx: number, gy: number, out: Float64Array): void {
  const fx = gx * scale - 0.5;
  const fy = gy * scale - 0.5;
  const x = Math.floor(fx);
  const y = Math.floor(fy);
  out.fill(0);
  if (gx < 0 || gy < 0 || gx >= CANVAS.width || fy >= raster.height) return;
  for (let j = 0; j < 2; j++) {
    for (let i = 0; i < 2; i++) {
      const sx = x + i;
      const sy = y + j;
      if (sx < 0 || sy < 0 || sx >= raster.width || sy >= raster.height) continue;
      const weight = (i ? fx - x : 1 - fx + x) * (j ? fy - y : 1 - fy + y);
      const p = (sy * raster.width + sx) * 4;
      const a = (raster.data[p + 3]! / 255) * weight;
      out[0]! += raster.data[p]! * a;
      out[1]! += raster.data[p + 1]! * a;
      out[2]! += raster.data[p + 2]! * a;
      out[3]! += a;
    }
  }
}
