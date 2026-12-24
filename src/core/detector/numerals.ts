/**
 * Checks whether the small number inside a square can still be read.
 * We do not guess at text in general: we know the exact shape that was printed, so we compare against it.
 */
import type { Quad } from "../domain";
import { clamp, median, type Raster } from "../image/raster";
import type { Mark, ShirtDesign } from "../shirt/design";
import { digitRects, GLYPHS, NUMBER_HEIGHT } from "../shirt/digits";
import { pixelAt } from "./light";

const GRID = 24;
/** Part of the square that holds the numeral, from -1 to 1. */
const REACH_X = 0.62;
const REACH_Y = 0.5;

const templates = new Map<string, Float32Array>();

/** 1 where the numeral is, 0 elsewhere, softened at the edges. */
function template(design: ShirtDesign, mark: Mark, number: number): Float32Array {
  const key = `${design.id}:${mark.rect.w}x${mark.rect.h}:${number}`;
  const hit = templates.get(key);
  if (hit) return hit;
  const rects = digitRects(number, { x: 0, y: 0, w: mark.rect.w, h: mark.rect.h });
  const out = new Float32Array(GRID * GRID);
  const SUB = 3;
  for (let j = 0; j < GRID * SUB; j++) {
    for (let i = 0; i < GRID * SUB; i++) {
      const x = (((((i + 0.5) / (GRID * SUB)) * 2 - 1) * REACH_X + 1) / 2) * mark.rect.w;
      const y = (((((j + 0.5) / (GRID * SUB)) * 2 - 1) * REACH_Y + 1) / 2) * mark.rect.h;
      if (rects.some((r) => x >= r.x && x < r.x + r.w && y >= r.y && y < r.y + r.h)) out[Math.floor(j / SUB) * GRID + Math.floor(i / SUB)]! += 1 / SUB ** 2;
    }
  }
  templates.set(key, out);
  return out;
}

export interface NumeralReading {
  /** The printed number that fits best. */
  best: number;
  /** How well the right number fits, from -1 to 1, and how well the best one does. */
  own: number;
  top: number;
  /** What each digit looks like now. Null when the square shows no clear number. */
  digits: DigitReading[] | null;
}

export interface DigitReading {
  printed: string;
  /** The digit whose blocks fit best. */
  looks: string;
  /** How many of its 15 blocks fit `looks` better than `printed`. 0 when they are the same. */
  lead: number;
  /** How many blocks still disagree with `looks`. */
  off: number;
}

interface Alignment { dx: number; dy: number; bendX: number; bendY: number }

/** Where a point of the numeral lies on the square, given how the picture bent and moved it. */
const bent = (a: number, b: number, { dx, dy, bendX, bendY }: Alignment): readonly [number, number] => [a + dx + bendX * (b * b - 0.08), b + dy + bendY * (a * a - 0.13)];

const at = (patch: Float32Array, x: number, y: number): number => {
  const [px, py] = [x, y].map((v) => Math.min(PATCH - 1, Math.max(0, Math.floor(((v / PATCH_REACH + 1) / 2) * PATCH))));
  return patch[py! * PATCH + px!]!;
};

/**
 * Reads the numeral block by block. An 8 and a 2 share most of their ink, so comparing whole shapes hardly tells them
 * apart. The two blocks that differ do.
 */
function readDigits(patch: Float32Array, mark: Mark, where: Alignment): DigitReading[] | null {
  const text = String(mark.number);
  const [w, h] = [(NUMBER_HEIGHT * 2 * mark.rect.h) / 5 / mark.rect.w, (NUMBER_HEIGHT * 2) / 5];
  const left = -(w * (text.length * 4 - 1)) / 2;
  const top = -NUMBER_HEIGHT;
  const block = (digit: number, row: number, col: number): number => {
    const seen = [-0.22, 0, 0.22].flatMap((j) => [-0.22, 0, 0.22].map((i) => at(patch, ...bent(left + (digit * 4 + col + 0.5 + i) * w, top + (row + 0.5 + j) * h, where))));
    return seen.reduce((a, b) => a + b, 0) / seen.length;
  };
  const cells = [...text].map((char, d) => GLYPHS[char]!.map((line, row) => [...line].map((on, col) => ({ on: on === "1", light: block(d, row, col) }))));
  const ink = median(cells.flat(2).filter((c) => c.on).map((c) => c.light));
  const ground = median([-0.62, 0.62].flatMap((b) => [-0.4, -0.2, 0, 0.2, 0.4].map((a) => at(patch, a, b))));
  if (ink - ground < MIN_CONTRAST) return null;
  return [...text].map((printed, d) => {
    const off = (digit: string): number => GLYPHS[digit]!.reduce((sum, line, row) => sum + [...line].reduce((s, on, col) => s + Math.abs(clamp((cells[d]![row]![col]!.light - ground) / (ink - ground), 0, 1) - Number(on)), 0), 0);
    const own = off(printed);
    const best = Object.keys(GLYPHS).map((digit) => ({ digit, off: off(digit) })).reduce((a, b) => (b.off < a.off ? b : a));
    return { printed, looks: best.digit, lead: own - best.off, off: best.off };
  });
}

/** Luminance of one square, looked up by position inside it. Built once, then read many times. */
const PATCH = 48;
const PATCH_REACH = 0.95;
/** Lightness between the numeral and its square before we read single blocks. */
const MIN_CONTRAST = 0.12;

function patchOf(image: Raster, quad: Quad, invert: boolean): Float32Array | null {
  const [tl, tr, br, bl] = quad;
  const out = new Float32Array(PATCH * PATCH);
  for (let j = 0; j < PATCH; j++) {
    const v = ((((j + 0.5) / PATCH) * 2 - 1) * PATCH_REACH + 1) / 2;
    for (let i = 0; i < PATCH; i++) {
      const u = ((((i + 0.5) / PATCH) * 2 - 1) * PATCH_REACH + 1) / 2;
      const x = (tl.x * (1 - u) + tr.x * u) * (1 - v) + (bl.x * (1 - u) + br.x * u) * v;
      const y = (tl.y * (1 - u) + tr.y * u) * (1 - v) + (bl.y * (1 - u) + br.y * u) * v;
      const c = pixelAt(image, x, y);
      if (!c) return null;
      const light = Math.cbrt(0.21 * c[0] + 0.72 * c[1] + 0.07 * c[2]);
      out[j * PATCH + i] = invert ? -light : light;
    }
  }
  return out;
}

/** Small shifts, and bends that a fold can give one square. */
const SHIFTS = [-0.12, -0.06, 0, 0.06, 0.12];
const BENDS = [-0.18, 0, 0.18];

export function readNumeral(image: Raster, design: ShirtDesign, mark: Mark, quad: Quad): NumeralReading | null {
  // Numerals are white on every ink except yellow, where they are black.
  const patch = patchOf(image, quad, mark.color === "yellow");
  if (!patch) return null;
  const mine = template(design, mark, mark.number);
  const seen = new Float32Array(GRID * GRID);
  let clearest = new Float32Array(GRID * GRID);
  let own = -1;
  let where: Alignment = { dx: 0, dy: 0, bendX: 0, bendY: 0 };
  for (const bendX of BENDS) for (const bendY of BENDS) for (const dy of SHIFTS) for (const dx of SHIFTS) {
    for (let j = 0; j < GRID; j++) {
      const b = (((j + 0.5) / GRID) * 2 - 1) * REACH_Y;
      for (let i = 0; i < GRID; i++) {
        const a = (((i + 0.5) / GRID) * 2 - 1) * REACH_X;
        seen[j * GRID + i] = at(patch, ...bent(a, b, { dx, dy, bendX, bendY }));
      }
    }
    const fit = correlate(seen, mine);
    if (fit > own) {
      own = fit;
      clearest = seen.slice();
      where = { dx, dy, bendX, bendY };
    }
  }
  let best = mark.number;
  let top = own;
  for (const { number } of design.marks) {
    const fit = correlate(clearest, template(design, mark, number));
    if (fit > top) {
      top = fit;
      best = number;
    }
  }
  return { best, own, top, digits: readDigits(patch, mark, where) };
}

function correlate(a: Float32Array, b: Float32Array): number {
  let ma = 0;
  let mb = 0;
  for (let i = 0; i < a.length; i++) {
    ma += a[i]!;
    mb += b[i]!;
  }
  ma /= a.length;
  mb /= b.length;
  let ab = 0;
  let aa = 0;
  let bb = 0;
  for (let i = 0; i < a.length; i++) {
    const x = a[i]! - ma;
    const y = b[i]! - mb;
    ab += x * y;
    aa += x * x;
    bb += y * y;
  }
  return ab / Math.sqrt(Math.max(1e-9, aa * bb));
}
