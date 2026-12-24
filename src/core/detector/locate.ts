/** Finds the printed shirt in a picture: which patch is which mark, under what light, on what surface. */
import type { Oklab, Rgb } from "../image/color";
import type { Raster } from "../image/raster";
import { COLOR_LAB, type ShirtDesign } from "../shirt/design";
import { align, namesFor, relearnPalette, type Alignment, type Labeled, type Palette } from "./align";
import { buildLattice, type Cell } from "./lattice";
import { gutterLight, medianRgb, readInk, roughLight, type Frame } from "./light";
import { findBlobs, looksLikeMark, mapContrast, mapPixels, type Blob, type PixelMap } from "./segment";
import { fitSurface, type Surface } from "./surface";

export interface SeenCell extends Cell {
  frame: Frame;
  /** Printed color with the light removed. Null when the fabric beside it could not be read. */
  lab: Oklab | null;
  white: Rgb;
  clipped: boolean;
}

export interface Located {
  cells: SeenCell[];
  alignment: Alignment;
  /** From lattice positions to the picture. */
  surface: Surface;
  light: Rgb;
  /** What each ink looks like here. The printed palette unless every color changed. */
  palette: Palette;
  /** True when colors could not tell us the order, only the number of rows and columns could. */
  byShapeOnly: boolean;
  gutter: { x: number; y: number };
}

export const frameOf = (blob: Blob): Frame => ({
  center: blob.center,
  halfAcross: { x: blob.across.x / 2, y: blob.across.y / 2 },
  halfDown: { x: blob.down.x / 2, y: blob.down.y / 2 },
});

interface Candidate extends Omit<Located, "surface"> { score: number }

export function locate(image: Raster, design: ShirtDesign, minMarks: number): Located | null {
  const mark = design.marks[0];
  if (!mark || design.cols < 2) return null;
  const aspect = mark.rect.w / mark.rect.h;
  const gutter = { x: (design.pitchX - mark.rect.w) / mark.rect.w, y: (design.pitchY - mark.rect.h) / mark.rect.h };
  const latticeOf = (map: PixelMap): Cell[] => buildLattice(findBlobs(image, map).filter((b) => looksLikeMark(b, aspect)), design);

  /** The fabric between the marks tells us the light. */
  const lightAmong = (cells: readonly Cell[]): Rgb | null => {
    const measured = cells.map((c) => gutterLight(image, frameOf(c.blob), gutter.x)).filter((c): c is Rgb => c !== null);
    return measured.length ? medianRgb(measured) : null;
  };
  const place = (cells: readonly Cell[], light: Rgb): Candidate | null => (cells.length < minMarks ? null : arrange(image, design, cells, light, gutter, minMarks));

  let best: Candidate | null = null;
  const consider = (c: Candidate | null): void => {
    if (c && (!best || c.score > best.score)) best = c;
  };
  const first = latticeOf(mapPixels(image, roughLight(image)));
  const light = lightAmong(first);
  if (light) {
    const again = latticeOf(mapPixels(image, light));
    consider(place(again.length >= first.length * 0.8 ? again : first, light));
  }
  const settled = (best as Candidate | null)?.score ?? 0;
  if (settled < design.marks.length * 0.85) {
    const cells = latticeOf(mapContrast(image));
    consider(place(cells, lightAmong(cells) ?? roughLight(image)));
  }
  const chosen = best as Candidate | null;
  if (!chosen) return null;
  const surface = fitSurface(chosen.cells.map((c) => ({ col: c.col, row: c.row, p: c.blob.center })));
  return surface && { ...chosen, surface };
}

/** Matches patches to printed marks, trusting the printed colors first and only the pattern second. */
function arrange(image: Raster, design: ShirtDesign, found: readonly Cell[], light: Rgb, gutter: Located["gutter"], minMarks: number): Candidate | null {
  const cells = found.map((cell): SeenCell => {
    const reading = readInk(image, frameOf(cell.blob), gutter.x, light);
    return { ...cell, frame: frameOf(cell.blob), lab: reading.lab, white: reading.white ?? light, clipped: reading.clipped };
  });
  const colored = cells.filter((c): c is SeenCell & { lab: Oklab } => c.lab !== null);
  const attempt = (palette: Palette): Candidate | null => {
    const labeled = colored.map((c): Labeled => ({ row: c.row, col: c.col, blob: c.blob, inks: namesFor(c.lab, palette) }));
    const alignment = align(labeled, design);
    // Random patches agree with some placement about as often as not. Ours must do clearly better.
    if (!alignment || alignment.agree < minMarks || alignment.agree < alignment.disagree * 2.5) return null;
    return { cells, alignment, light, palette, byShapeOnly: false, gutter, score: alignment.agree - alignment.disagree };
  };
  const plain = attempt(COLOR_LAB);
  if (plain && plain.score > colored.length * 0.8) return plain;
  const learned = relearnPalette(colored, design, COLOR_LAB);
  const second = learned && attempt(learned);
  if (second && second.score > (plain?.score ?? 0) + 2) return { ...second, score: second.score * 0.98 };
  return plain ?? byShape(design, cells, light, gutter);
}

/** Colors tell us nothing, but a full sheet with the right number of rows and columns can only be our print. */
function byShape(design: ShirtDesign, cells: SeenCell[], light: Rgb, gutter: Located["gutter"]): Candidate | null {
  const extent = (axis: "row" | "col"): [number, number] => [Math.min(...cells.map((c) => c[axis])), Math.max(...cells.map((c) => c[axis]))];
  const [r0, r1] = extent("row");
  const [c0, c1] = extent("col");
  if (r1 - r0 + 1 !== design.rows || c1 - c0 + 1 !== design.cols || cells.length < design.marks.length * 0.85) return null;
  const straight = (from: number, count: number): Map<number, number> => new Map(Array.from({ length: count }, (_, i) => [from + i, i]));
  const alignment: Alignment = { rows: straight(r0, design.rows), cols: straight(c0, design.cols), mirrored: false, rowOffset: -r0, colOffset: -c0, agree: 0, disagree: 0 };
  return { cells, alignment, light, palette: COLOR_LAB, byShapeOnly: true, gutter, score: cells.length * 0.5 };
}
