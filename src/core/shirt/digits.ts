/** The numbers in the squares. Outlines, not a font file, so the shirt is drawn the same on every machine. */
import type { Rect } from "./design";
import { DIGITS } from "./numeral-outlines";

/** How much of its square a number is tall. */
export const NUMBER_HEIGHT = 0.5;
/** Digits are drawn a little wider than the font has them, so thin strokes survive a small picture. */
const WIDEN = 1.14;
/** Space between two digits, as a share of their height. */
const GAP = 0.09;

type P = readonly [number, number];
/** One digit in place: its box, and its outlines. The first outline is the outside, the others are holes. */
export interface PlacedDigit { char: string; box: Rect; contours: readonly (readonly P[])[] }

/** Lays a whole number out in the middle of a box. */
export function placeDigits(value: number, box: Rect, heightShare = NUMBER_HEIGHT): PlacedDigit[] {
  const text = [...String(value)];
  const high = box.h * heightShare;
  const wide = text.map((char) => DIGITS[char]!.width * WIDEN * high);
  let x = box.x + (box.w - wide.reduce((a, b) => a + b, 0) - GAP * high * (text.length - 1)) / 2;
  const y = box.y + (box.h - high) / 2;
  return text.map((char, i) => {
    const left = x;
    x += wide[i]! + GAP * high;
    return {
      char,
      box: { x: left, y, w: wide[i]!, h: high },
      contours: DIGITS[char]!.contours.map((c) => c.map(([u, v]): P => [left + u * WIDEN * high, y + v * high])),
    };
  });
}

export const DIGIT_CHARS: readonly string[] = [..."0123456789"];

/** Whether a point lies on the ink of a placed digit. */
export function inkAt({ box, contours }: PlacedDigit, x: number, y: number): boolean {
  if (x < box.x || x > box.x + box.w || y < box.y || y > box.y + box.h) return false;
  let inside = false;
  for (const line of contours) for (let i = 0, j = line.length - 1; i < line.length; j = i++) {
    const [[ax, ay], [bx, by]] = [line[i]!, line[j]!];
    if (ay > y !== by > y && x < ((bx - ax) * (y - ay)) / (by - ay) + ax) inside = !inside;
  }
  return inside;
}

// ------------------------------------------------------------------ the first print
/** The block numbers of shirt version 1. Only pictures bought with that shirt still show them. */
export const BLOCKS: Readonly<Record<string, readonly string[]>> = {
  "0": ["111", "101", "101", "101", "111"],
  "1": ["110", "010", "010", "010", "111"],
  "2": ["111", "001", "111", "100", "111"],
  "3": ["111", "001", "011", "001", "111"],
  "4": ["101", "101", "111", "001", "001"],
  "5": ["111", "100", "111", "001", "111"],
  "6": ["111", "100", "111", "101", "111"],
  "7": ["111", "001", "010", "010", "010"],
  "8": ["111", "101", "111", "101", "111"],
  "9": ["111", "101", "111", "001", "111"],
};
export const BLOCK_HEIGHT = 0.4;

/** The same layout for version 1: every block is a small square of its own. */
export function placeBlockDigits(value: number, box: Rect): PlacedDigit[] {
  const text = [...String(value)];
  const unit = (box.h * BLOCK_HEIGHT) / 5;
  const left = box.x + (box.w - unit * (text.length * 4 - 1)) / 2;
  const top = box.y + (box.h - unit * 5) / 2;
  return text.map((char, d) => {
    const x = left + d * unit * 4;
    const contours = BLOCKS[char]!.flatMap((line, row) =>
      [...line.matchAll(/1+/g)].map((run): P[] => {
        const [x0, x1, y0] = [x + run.index * unit, x + (run.index + run[0].length) * unit, top + row * unit];
        return [[x0, y0], [x1, y0], [x1, y0 + unit], [x0, y0 + unit]];
      }));
    return { char, box: { x, y: top, w: unit * 3, h: unit * 5 }, contours };
  });
}
