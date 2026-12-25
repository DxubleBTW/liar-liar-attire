import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import sharp from "sharp";
import { alongHanger, askSign, field, FIELD, INK_OF, NUMBERED, piles, printed, STRIPES, stripeSpot, SWAPPED, tellSign } from "@/ui/film/stage/forms";

const far = (a: { x: number; y: number }, b: { x: number; y: number }): number => Math.hypot(a.x - b.x, a.y - b.y);
const nearest = (spots: { x: number; y: number }[]): number => Math.min(...spots.flatMap((a, i) => spots.slice(i + 1).map((b) => far(a, b))));

describe("where the squares go", () => {
  it("prints 28 squares in 7 rows of 4 without touching", () => {
    const spots = Array.from({ length: NUMBERED }, (_, i) => printed(i));
    expect(new Set(spots.map((p) => p.y.toFixed(3))).size).toBe(7);
    expect(nearest(spots)).toBeGreaterThan(0.85);
  });
  it("gives every square an ink", () => {
    expect(INK_OF).toHaveLength(NUMBERED);
  });
  it("swaps two squares and only those two", () => {
    const moved = Array.from({ length: NUMBERED }, (_, i) => SWAPPED(i)).flatMap((to, i) => (to === i ? [] : [i]));
    expect(moved).toEqual([5, 10]);
  });
  it("piles one square for each preview", () => {
    const at = piles([19, 2, 9]);
    expect(at).toHaveLength(30);
    expect(at.filter((p) => p.pile === 0)).toHaveLength(19);
    expect(nearest(at)).toBeGreaterThan(0.85);
    // A taller pile means more previews.
    const height = (pile: number): number => Math.max(...at.filter((p) => p.pile === pile).map((p) => p.y));
    expect(height(0)).toBeGreaterThan(height(2));
    expect(height(2)).toBeGreaterThan(height(1));
  });
  it.each([["shop", "stripes.webp"], ["ai", "stripes-fib.webp"]] as const)("counts the stripes that are really in the picture: %s", async (side, file) => {
    const { data, info } = await sharp(readFileSync(`public/clothes/${file}`)).ensureAlpha().raw().toBuffer({ resolveWithObject: true });
    const x = Math.floor(info.width / 2);
    const navy = Array.from({ length: info.height }, (_, y) => { const at = (y * info.width + x) * 4; return data[at + 3]! > 200 && data[at + 2]! - data[at]! > 25 && data[at]! < 90; });
    const middles: number[] = [];
    for (let y = 1, from = 0; y < navy.length; y++) { if (navy[y] && !navy[y - 1]) from = y; if (!navy[y] && navy[y - 1] && y - from > 8) middles.push((from + y) / 2 / info.height); }
    expect(middles).toHaveLength(STRIPES[side].count);
    middles.forEach((share, i) => expect(stripeSpot(i, side === "ai").share).toBeCloseTo(share, 2));
  });
  it("leaves square 11 without a stripe on the try-on", () => {
    expect(stripeSpot(10, false).lost).toBe(false);
    expect(stripeSpot(10, true).lost).toBe(true);
    expect(stripeSpot(9, true).lost).toBe(false);
  });
  it("spreads the hanger beads evenly", () => {
    const beads = Array.from({ length: NUMBERED }, (_, i) => alongHanger(i / NUMBERED));
    expect(nearest(beads)).toBeGreaterThan(0.6);
  });
  it("builds both signs from all 28 squares, and the dot stays where it is", () => {
    const [ask, tell] = [askSign, tellSign].map((sign) => Array.from({ length: NUMBERED }, (_, i) => sign(i))) as [ReturnType<typeof askSign>[], ReturnType<typeof tellSign>[]];
    for (const spots of [ask, tell]) {
      expect(nearest(spots)).toBeGreaterThan(0.85);
      expect(new Set(spots.map((p) => `${p.x.toFixed(2)},${p.y.toFixed(2)}`)).size).toBe(NUMBERED);
    }
    expect(ask.slice(24).map(({ x, y }) => [x, y])).toEqual(tell.slice(24).map(({ x, y }) => [x, y]));
    // The curve of the question mark is wider than the bar of the exclamation mark.
    const width = (spots: { x: number }[]): number => Math.max(...spots.map((p) => p.x)) - Math.min(...spots.map((p) => p.x));
    expect(width(ask)).toBeGreaterThan(width(tell) + 1);
  });
  it("lays 100 squares in the field", () => {
    expect(new Set(Array.from({ length: FIELD }, (_, i) => { const p = field(i); return `${p.x},${p.y}`; })).size).toBe(100);
  });
});
