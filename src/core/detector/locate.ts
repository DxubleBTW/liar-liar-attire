/** Finds the printed shirt in a picture: which patch is which mark, under what light, on what surface. */
import type { Oklab, Rgb } from "../image/color";
import type { Raster } from "../image/raster";
import type { InkColor, ShirtDesign } from "../shirt/design";
import { align, type Alignment, type Labeled } from "./align";
import { buildLattice, type Cell } from "./lattice";
import { gutterLight, medianRgb, nameInk, readInk, roughLight, type Frame } from "./light";
import { findBlobs, looksLikeMark, mapPixels, type Blob } from "./segment";
import { fitSurface, type Surface } from "./surface";

export interface SeenCell extends Cell {
  frame: Frame;
  ink: InkColor | null;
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
  /** Degrees every hue seems to have turned. Zero for an honest picture. */
  hueTurn: number;
  gutter: { x: number; y: number };
}

/** Tried from no turn outward, each step needing more evidence. */
const HUE_TURNS = [0, -18, 18, -36, 36, -54, 54];

export const frameOf = (blob: Blob): Frame => ({
  center: blob.center,
  halfAcross: { x: blob.across.x / 2, y: blob.across.y / 2 },
  halfDown: { x: blob.down.x / 2, y: blob.down.y / 2 },
});

export function locate(image: Raster, design: ShirtDesign, minMarks: number): Located | null {
  const mark = design.marks[0];
  if (!mark || design.cols < 2) return null;
  const aspect = mark.rect.w / mark.rect.h;
  const gutter = (design.pitchX - mark.rect.w) / mark.rect.w;
  const find = (light: Rgb): Cell[] => buildLattice(findBlobs(image, mapPixels(image, light)).filter((b) => looksLikeMark(b, aspect)), design);

  let light = roughLight(image);
  let cells = find(light);
  if (cells.length < minMarks) return null;
  // The first look used a guess for the light. The fabric between the marks now tells us the real one.
  const measured = cells.map((c) => gutterLight(image, frameOf(c.blob), gutter)).filter((c): c is Rgb => c !== null);
  if (measured.length > 0) {
    const better = medianRgb(measured);
    const again = find(better);
    if (again.length >= cells.length * 0.8) {
      light = better;
      cells = again;
    }
  }

  const read = cells.map((cell) => ({ ...cell, frame: frameOf(cell.blob), reading: readInk(image, frameOf(cell.blob), gutter, light) }));
  let best: { score: number; turn: number; alignment: Alignment; cells: SeenCell[] } | null = null;
  for (const turn of HUE_TURNS) {
    const named = read.map(({ reading, ...cell }): SeenCell => ({
      ...cell,
      lab: reading.lab,
      white: reading.white ?? light,
      clipped: reading.clipped,
      ink: reading.lab ? nameInk(reading.lab, turn) : null,
    }));
    const labeled = named.filter((c): c is SeenCell & Labeled => c.ink !== null);
    const alignment = align(labeled, design);
    if (!alignment) continue;
    const score = alignment.agree - alignment.disagree * 1.25 - (Math.abs(turn) / 18) * (1 + labeled.length * 0.04);
    if (!best || score > best.score) best = { score, turn, alignment, cells: named };
  }
  // A random set of patches agrees with some placement about as often as not. Ours must do clearly better.
  if (!best || best.alignment.agree < minMarks || best.alignment.agree < best.alignment.disagree * 2) return null;
  const surface = fitSurface(best.cells.map((c) => ({ col: c.col, row: c.row, p: c.blob.center })));
  if (!surface) return null;
  return { cells: best.cells, alignment: best.alignment, surface, light, hueTurn: best.turn, gutter: { x: gutter, y: (design.pitchY - mark.rect.h) / mark.rect.h } };
}
