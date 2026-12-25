/**
 * Checks whether the small number inside a square can still be read.
 * We do not guess at text in general: we know the exact shape that was printed, so we compare against it.
 */
import type { Quad } from "../domain";
import { clamp, median, quantile, type Raster } from "../image/raster";
import type { Mark, ShirtDesign } from "../shirt/design";
import { BLOCK_HEIGHT, DIGIT_CHARS, inkAt, NUMBER_HEIGHT, placeBlockDigits, placeDigits, type PlacedDigit } from "../shirt/digits";
import { pixelAt } from "./light";

const GRID = 24;

/** How one version of the shirt prints its numbers, and how finely each digit is compared. */
interface Print {
  place: (value: number, box: { x: number; y: number; w: number; h: number }) => PlacedDigit[];
  height: number;
  /** Part of the square that holds the number, from -1 to 1. */
  reachX: number;
  reachY: number;
  cols: number;
  rows: number;
  /** Where a cell is sampled, as shares of the cell. */
  spots: readonly number[];
  /** Rows of the square that never carry ink. */
  bare: number;
}
const PRINTS: Record<ShirtDesign["version"], Print> = {
  "1": { place: placeBlockDigits, height: BLOCK_HEIGHT, reachX: 0.62, reachY: 0.5, cols: 3, rows: 5, spots: [-0.22, 0, 0.22], bare: 0.62 },
  "2": { place: placeDigits, height: NUMBER_HEIGHT, reachX: 0.7, reachY: 0.6, cols: 5, rows: 7, spots: [-0.3, 0, 0.3], bare: 0.7 },
};
/** The square from -1 to 1 both ways, which is how positions on it are written here. */
const SQUARE = { x: -1, y: -1, w: 2, h: 2 };

const templates = new Map<string, Float32Array>();

/** 1 where the number is, 0 elsewhere, softened at the edges. */
function template(design: ShirtDesign, number: number): Float32Array {
  const key = `${design.version}:${number}`;
  const hit = templates.get(key);
  if (hit) return hit;
  const { place, reachX, reachY } = PRINTS[design.version];
  const digits = place(number, SQUARE);
  const out = new Float32Array(GRID * GRID);
  const SUB = 3;
  for (let j = 0; j < GRID * SUB; j++) for (let i = 0; i < GRID * SUB; i++) {
    const [x, y] = [(((i + 0.5) / (GRID * SUB)) * 2 - 1) * reachX, (((j + 0.5) / (GRID * SUB)) * 2 - 1) * reachY];
    if (digits.some((d) => inkAt(d, x, y))) out[Math.floor(j / SUB) * GRID + Math.floor(i / SUB)]! += 1 / SUB ** 2;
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
  /** The digit whose shape fits best. */
  looks: string;
  /** How much of its shape fits `looks` better than `printed`, in fifteenths of the digit. 0 when they are the same. */
  lead: number;
  /** How much still disagrees with `looks`, in fifteenths. */
  off: number;
}

interface Alignment { dx: number; dy: number; bendX: number; bendY: number }

/** Where a point of the numeral lies on the square, given how the picture bent and moved it. */
const bent = (a: number, b: number, { dx, dy, bendX, bendY }: Alignment): readonly [number, number] => [a + dx + bendX * (b * b - 0.08), b + dy + bendY * (a * a - 0.13)];

const line = (v: number): number => clamp(Math.floor(((v / PATCH_REACH + 1) / 2) * PATCH), 0, PATCH - 1);
/** Where a point of the square lies in its patch. */
const indexOf = (x: number, y: number): number => line(y) * PATCH + line(x);
/** The same points under every alignment, one alignment after the other. Worked out once: this is most of the time a reading takes. */
const placesOf = (points: readonly (readonly [number, number])[]): Uint16Array => Uint16Array.from(ALIGNMENTS.flatMap((where) => points.map(([x, y]) => indexOf(...bent(x, y, where)))));

/** Where the cells of one digit lie, and how much ink each of the ten digits would put into them. */
interface Cells { places: Uint16Array; count: number; perCell: number; cover: Float64Array[] }
const cellCache = new Map<string, Cells[]>();

function cellsOf(design: ShirtDesign, number: number): Cells[] {
  const key = `${design.version}:${number}`;
  const hit = cellCache.get(key);
  if (hit) return hit;
  const { place, cols, rows, spots } = PRINTS[design.version];
  const digits = place(number, SQUARE);
  const widest = place(8, SQUARE)[0]!.box.w;
  const made = digits.map((own, d): Cells => {
    const { box } = own;
    const middle = box.x + box.w / 2;
    // A narrow 1 that turned into an 8 needs more room than it had, up to the digit beside it.
    const [before, after] = [digits[d - 1]?.box, digits[d + 1]?.box];
    const from = Math.max(middle - widest / 2, before ? (before.x + before.w + box.x) / 2 : -1);
    const to = Math.min(middle + widest / 2, after ? (box.x + box.w + after.x) / 2 : 1);
    const cells = Array.from({ length: rows * cols }, (_, i) => {
      const [row, col] = [Math.floor(i / cols), i % cols];
      return spots.flatMap((v) => spots.map((u): readonly [number, number] => [from + ((col + 0.5 + u) * (to - from)) / cols, box.y + ((row + 0.5 + v) * box.h) / rows]));
    });
    const cover = DIGIT_CHARS.map((char) => {
      const [shape] = place(Number(char), SQUARE);
      const shift = middle - (shape!.box.x + shape!.box.w / 2);
      return Float64Array.from(cells.map((cell) => cell.filter(([x, y]) => inkAt(shape!, x - shift, y)).length / cell.length));
    });
    return { places: placesOf(cells.flat()), count: cells.length, perCell: spots.length ** 2, cover };
  });
  cellCache.set(key, made);
  return made;
}

/**
 * Reads the number digit by digit and cell by cell. An 8 and a 2 share most of their ink, so comparing whole shapes hardly
 * tells them apart. The few cells that differ do. Every candidate may line up in the way that suits it best, because a
 * redrawn number seldom sits exactly where the old one did.
 */
function readDigits(patch: Float32Array, design: ShirtDesign, mark: Mark): DigitReading[] | null {
  const text = [...String(mark.number)];
  const { bare, reachX, reachY } = PRINTS[design.version];
  const ground = median([-bare, bare].flatMap((b) => [-0.4, -0.2, 0, 0.2, 0.4].map((a) => patch[indexOf(a, b)]!)));
  const inner = Array.from({ length: 400 }, (_, i) => patch[indexOf((((i % 20) + 0.5) / 10 - 1) * reachX * 0.7, ((Math.floor(i / 20) + 0.5) / 10 - 1) * reachY * 0.7)]!);
  const ink = quantile(inner, 0.94);
  if (ink - ground < MIN_CONTRAST) return null;
  const cells = cellsOf(design, mark.number);
  const charOf = text.map((char) => DIGIT_CHARS.indexOf(char));

  let printed = Infinity;
  let best = { total: Infinity, digits: [] as { own: number; looks: number; off: number }[] };
  for (let w = 0; w < ALIGNMENTS.length; w++) {
    const digits = cells.map(({ places, count, perCell, cover }, d) => {
      const off = new Float64Array(cover.length);
      for (let i = 0, p = w * count * perCell; i < count; i++) {
        let light = 0;
        for (let k = 0; k < perCell; k++) light += patch[places[p++]!]!;
        light = clamp((light / perCell - ground) / (ink - ground), 0, 1);
        for (let c = 0; c < off.length; c++) off[c]! += (Math.abs(light - cover[c]![i]!) * 15) / count;
      }
      const own = off[charOf[d]!]!;
      const looks = off.reduce((a, v, c) => (v < off[a]! ? c : a), charOf[d]!);
      return { own, looks, off: off[looks]! };
    });
    const total = digits.reduce((sum, d) => sum + d.off, 0);
    printed = Math.min(printed, digits.reduce((sum, d) => sum + d.own, 0));
    if (total < best.total) best = { total, digits };
  }
  return best.digits.map(({ own, looks, off }, d) => ({ printed: text[d]!, looks: DIGIT_CHARS[looks]!, lead: Math.min(own - off, printed - best.total), off }));
}

/** Luminance of one square, looked up by position inside it. Built once, then read many times. */
const PATCH = 48;
const PATCH_REACH = 0.95;
/** Lightness between the number and its square before we read single digits. */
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
const ALIGNMENTS: readonly Alignment[] = BENDS.flatMap((bendX) => BENDS.flatMap((bendY) => SHIFTS.flatMap((dy) => SHIFTS.map((dx) => ({ dx, dy, bendX, bendY })))));

const grids = new Map<string, Uint16Array>();
function gridOf(version: ShirtDesign["version"]): Uint16Array {
  const hit = grids.get(version);
  if (hit) return hit;
  const { reachX, reachY } = PRINTS[version];
  const made = placesOf(Array.from({ length: GRID * GRID }, (_, i) => [(((i % GRID) + 0.5) / GRID * 2 - 1) * reachX, ((Math.floor(i / GRID) + 0.5) / GRID * 2 - 1) * reachY] as const));
  grids.set(version, made);
  return made;
}

export function readNumeral(image: Raster, design: ShirtDesign, mark: Mark, quad: Quad): NumeralReading | null {
  // Numerals are white on every ink except yellow, where they are black.
  const patch = patchOf(image, quad, mark.color === "yellow");
  if (!patch) return null;
  const mine = template(design, mark.number);
  const places = gridOf(design.version);
  const seen = new Float32Array(GRID * GRID);
  let clearest = new Float32Array(GRID * GRID);
  let own = -1;
  for (let w = 0; w < ALIGNMENTS.length; w++) {
    for (let i = 0; i < seen.length; i++) seen[i] = patch[places[w * seen.length + i]!]!;
    const fit = correlate(seen, mine);
    if (fit > own) {
      own = fit;
      clearest = seen.slice();
    }
  }
  let best = mark.number;
  let top = own;
  for (const { number } of design.marks) {
    const fit = correlate(clearest, template(design, number));
    if (fit > top) {
      top = fit;
      best = number;
    }
  }
  return { best, own, top, digits: readDigits(patch, design, mark) };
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
