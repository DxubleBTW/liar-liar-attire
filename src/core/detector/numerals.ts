/**
 * Checks whether the small number inside a square can still be read.
 * We do not guess at text in general: we know the exact shape that was printed, so we compare against it.
 */
import type { Quad } from "../domain";
import type { Raster } from "../image/raster";
import type { Mark, ShirtDesign } from "../shirt/design";
import { digitRects } from "../shirt/digits";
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
}

/** Luminance of one square, looked up by position inside it. Built once, then read many times. */
const PATCH = 48;
const PATCH_REACH = 0.95;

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
  for (const bendX of BENDS) for (const bendY of BENDS) for (const dy of SHIFTS) for (const dx of SHIFTS) {
    for (let j = 0; j < GRID; j++) {
      const b = (((j + 0.5) / GRID) * 2 - 1) * REACH_Y;
      for (let i = 0; i < GRID; i++) {
        const a = (((i + 0.5) / GRID) * 2 - 1) * REACH_X;
        const x = a + dx + bendX * (b * b - 0.08);
        const y = b + dy + bendY * (a * a - 0.13);
        const px = Math.min(PATCH - 1, Math.max(0, Math.floor(((x / PATCH_REACH + 1) / 2) * PATCH)));
        const py = Math.min(PATCH - 1, Math.max(0, Math.floor(((y / PATCH_REACH + 1) / 2) * PATCH)));
        seen[j * GRID + i] = patch[py * PATCH + px]!;
      }
    }
    const fit = correlate(seen, mine);
    if (fit > own) {
      own = fit;
      clearest = seen.slice();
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
  return { best, own, top };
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
