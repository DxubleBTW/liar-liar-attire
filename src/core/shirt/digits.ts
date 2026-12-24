import type { Rect } from "./design";

/** Our own 3 x 5 block numerals. No fonts, so the shirt renders the same on every machine. */
export const GLYPHS: Readonly<Record<string, readonly string[]>> = {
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

/** How much of its square a number is tall. */
export const NUMBER_HEIGHT = 0.4;

/** Rectangles that draw a whole number centered in a box. Neighboring blocks in a row are joined. */
export function digitRects(value: number, box: Rect, heightShare = NUMBER_HEIGHT): Rect[] {
  const text = String(value);
  const unit = (box.h * heightShare) / 5;
  const width = unit * (text.length * 3 + (text.length - 1));
  let x = box.x + (box.w - width) / 2;
  const y = box.y + (box.h - unit * 5) / 2;
  const rects: Rect[] = [];
  for (const char of text) {
    GLYPHS[char]!.forEach((line, row) => {
      for (const run of line.matchAll(/1+/g)) {
        rects.push({ x: x + run.index * unit, y: y + row * unit, w: run[0].length * unit, h: unit });
      }
    });
    x += unit * 4;
  }
  return rects;
}
