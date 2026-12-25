/** Where every square goes in each scene. Plain arithmetic, no three.js, so it can be tested. */

export type Ink = "violet" | "pink" | "sky" | "green" | "ink" | "ice";
export const INKS: Record<Ink, string> = { violet: "#5a24ee", pink: "#ee1f8f", sky: "#139fe8", green: "#0da557", ink: "#10131f", ice: "#d6e4ff" };
/** Squares with a number, and all squares. The rest is glitter until the blind test needs 100. */
export const NUMBERED = 28;
export const FIELD = 100;
export const INK_OF: readonly Ink[] = ["violet", "pink", "sky", "ink", "ice", "ink", "green", "violet", "green", "sky", "ice", "ink", "violet", "ink", "pink", "green", "green", "ice", "violet", "sky", "pink", "sky", "green", "ink", "ice", "violet", "pink", "ice"];
const INK_ORDER: readonly Ink[] = ["violet", "pink", "sky", "green", "ink", "ice"];
export const inkOf = (i: number): Ink => INK_OF[i] ?? INK_ORDER[(i * 5 + 2) % 6]!;

export interface Spot { x: number; y: number; z: number }

/** World units per pixel of the 1024 px shirt picture. */
export const UNIT = 1 / 92;
export const SHIRT = 1024 * UNIT;
export const printed = (i: number): Spot => ({ x: (360 + 99 * (i % 4) - 512) * UNIT, y: -(309 + 82.6 * Math.floor(i / 4) - 512) * UNIT, z: 0 });

/** The try-on put 6 where 11 belongs, and the other way round. It also turned 14 into 41. */
export const SWAPPED = (i: number): number => (i === 5 ? 10 : i === 10 ? 5 : i);
export const MADE_UP = 13;
export const WRONG: readonly number[] = [5, 10, MADE_UP];

/** 1 to 28 on a spiral staircase. */
export const stairs = (i: number, turn: number): Spot & { face: number } => {
  const a = i * 0.56 + turn;
  return { x: Math.sin(a) * 3.1, y: 3.7 - (i / (NUMBERED - 1)) * 7.4, z: Math.cos(a) * 3.1, face: a };
};

/** One tower for each ink. */
export const towers = (i: number): Spot => {
  const ink = INK_OF[i]!;
  const step = INK_OF.slice(0, i).filter((other) => other === ink).length;
  return { x: (INK_ORDER.indexOf(ink) - 2.5) * 1.5, y: -3.2 + step * 1.02, z: 0 };
};

/** One square for each preview, three to a row. */
export function piles(counts: readonly number[]): (Spot & { pile: number; step: number })[] {
  return counts.flatMap((n, pile) => Array.from({ length: n }, (_, k) => ({
    x: (pile - (counts.length - 1) / 2) * 4 + ((k % 3) - 1) * 1.08, y: -3.45 + Math.floor(k / 3) * 0.98, z: 0, pile, step: k,
  })));
}

/** 10 by 10. The first square is at the back on the left. */
export const field = (i: number): Spot => ({ x: ((i % 10) - 4.5) * 1.16, y: (4.5 - Math.floor(i / 10)) * 1.06, z: 0 });

/** The outline of a clothes hanger: hook, neck, right arm, bar, left arm. */
const HANGER: readonly (readonly [number, number])[] = (() => {
  const hook = Array.from({ length: 13 }, (_, k) => { const a = Math.PI * (1.02 - (k / 12) * 1.5); return [Math.cos(a) * 0.82, 3.35 + Math.sin(a) * 0.82] as const; });
  return [...hook, [0, 2.1], [0, 1.75], [4.5, -0.35], [4.75, -0.85], [4.3, -1.15], [-4.3, -1.15], [-4.75, -0.85], [-4.5, -0.35], [-0.7, 1.42]];
})();
const LENGTHS = HANGER.slice(1).map(([x, y], k) => Math.hypot(x - HANGER[k]![0], y - HANGER[k]![1]));
const LENGTH = LENGTHS.reduce((a, b) => a + b, 0);
export function alongHanger(share: number): Spot & { lean: number } {
  let left = share * LENGTH;
  for (let k = 0; k < LENGTHS.length; k++) {
    if (left <= LENGTHS[k]! || k === LENGTHS.length - 1) {
      const [[ax, ay], [bx, by]] = [HANGER[k]!, HANGER[k + 1]!];
      const t = left / LENGTHS[k]!;
      return { x: ax + (bx - ax) * t, y: ay + (by - ay) * t, z: 0, lean: Math.atan2(by - ay, bx - ax) };
    }
    left -= LENGTHS[k]!;
  }
  throw new Error("the hanger has no length");
}

/** The dot under both signs: the last four squares. */
const dot = (i: number): Spot & { lean: number } => ({ x: ((i % 2) - 0.5) * 0.96, y: -4.25 - Math.floor((i - 24) / 2) * 0.96, z: 0, lean: 0 });
/** A question mark: 11 squares on the outside of the curve, 7 on the inside, 6 down the stem. */
export function askSign(i: number): Spot & { lean: number } {
  if (i >= 24) return dot(i);
  if (i >= 18) return { x: ((i % 2) - 0.5) * 0.96, y: -0.95 - Math.floor((i - 18) / 2) * 0.96, z: 0, lean: 0 };
  const [step, steps, r] = i < 11 ? [i, 10, 2.36] : [i - 11, 6, 1.4];
  const a = Math.PI * (1.08 - (step / steps) * 1.4);
  return { x: Math.cos(a) * r, y: 1.6 + Math.sin(a) * r, z: 0, lean: a - Math.PI / 2 };
}
/** An exclamation mark that gets thinner toward the dot. */
export function tellSign(i: number): Spot & { lean: number } {
  if (i >= 24) return dot(i);
  let left = i;
  for (const [row, wide] of [4, 4, 4, 3, 3, 2, 2, 2].entries()) {
    if (left < wide) return { x: (left - (wide - 1) / 2) * 0.96, y: 3.96 - row * 0.96, z: 0, lean: 0 };
    left -= wide;
  }
  throw new Error("the sign has no more room");
}

/** The striped shirt: where its first and last stripe are, as a share of the picture. The try-on drew one less and spread them out. */
export const STRIPES = { shop: { count: 11, first: 0.319, last: 0.857 }, ai: { count: 10, first: 0.321, last: 0.853 } } as const;
/** The stripe that square `i` counts. Odd numbers stand on the left and even ones on the right. */
export function stripeSpot(i: number, ai: boolean): { share: number; side: -1 | 1; lost: boolean } {
  const { count, first, last } = ai ? STRIPES.ai : STRIPES.shop;
  return { share: first + ((last - first) * i) / (count - 1), side: i % 2 ? 1 : -1, lost: i >= count };
}

/** How a dropped square falls and settles: the height above its place after t seconds. */
export function drop(t: number, from: number): number {
  if (t <= 0) return from;
  const g = 42;
  const land = Math.sqrt((2 * from) / g);
  if (t < land) return from - (g * t * t) / 2;
  let speed = g * land * 0.34;
  let at = t - land;
  for (let hop = 0; hop < 3; hop++) {
    const long = (2 * speed) / g;
    if (at < long) return speed * at - (g * at * at) / 2;
    at -= long;
    speed *= 0.34;
  }
  return 0;
}
