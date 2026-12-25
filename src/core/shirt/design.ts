/**
 * The test shirt. Everything printed on it is computed from a version and a seed,
 * so we always know exactly what an honest try-on should show.
 */
import { hexToRgb, rgbToOklab, type Oklab } from "../image/color";
import { seededRandom } from "../image/raster";

/** "1" had block numbers, grey steps and side ticks. Only pictures bought with it are read that way. */
export type ShirtVersion = "1" | "2";
export const SHIRT_VERSION: ShirtVersion = "2";

/** Garment canvas, in print units. All positions below use these units. */
export const CANVAS = { width: 1300, height: 1440 } as const;
/** The torso part of the shirt, laid flat. */
export const BODY = { left: 260, right: 1040, center: 650, shoulderY: 150, hemY: 1330 } as const;
/** Halfway down the slope from collar to sleeve, where a body gets wide. */
export const SHOULDERS = 190;
/** The dark band near the hem, with a white rim under it that no waistband has. */
export const HEM_BAND = { top: 1236, bottom: 1278 } as const;
/** Where the squares may start. The chest above it stays bare. */
export const PRINT_TOP = 290;
/** How round the corners of a square are, in print units. */
export const CORNER = 13;

export const FABRIC = "#fbfaf6";

/** No red or orange: skin sits there, and our interface keeps that color for fibs. */
export const PALETTE = {
  ink: "#16131c",
  violet: "#5b21e8",
  sky: "#0fa3e8",
  green: "#0c9a48",
  yellow: "#f7c600",
  pink: "#e5178a",
} as const;
export type InkColor = keyof typeof PALETTE;
export const COLOR_KEYS = Object.keys(PALETTE) as InkColor[];
export const COLOR_LAB: Record<InkColor, Oklab> = Object.fromEntries(
  COLOR_KEYS.map((k) => [k, rgbToOklab(...hexToRgb(PALETTE[k]))]),
) as Record<InkColor, Oklab>;

export interface Rect { x: number; y: number; w: number; h: number }

export interface Mark {
  id: string;
  number: number;
  row: number;
  col: number;
  color: InkColor;
  rect: Rect;
}

export type DesignId = "blocks" | "grid" | "stripes" | "plain";

export interface ShirtDesign {
  id: DesignId;
  name: string;
  version: ShirtVersion;
  seed: number;
  rows: number;
  cols: number;
  /** Distance between neighboring mark centers. */
  pitchX: number;
  pitchY: number;
  /** Center of the first mark. */
  originX: number;
  originY: number;
  marks: Mark[];
}

const SPECS: Record<DesignId, { name: string; rows: number; cols: number; pitchX: number; pitchY: number; cellW: number; cellH: number; top: number }> = {
  blocks: { name: "Big blocks", rows: 7, cols: 4, pitchX: 128, pitchY: 128, cellW: 100, cellH: 100, top: 326 },
  grid: { name: "Fine grid", rows: 10, cols: 6, pitchX: 88, pitchY: 88, cellW: 68, cellH: 68, top: 330 },
  stripes: { name: "Stripes", rows: 13, cols: 1, pitchX: 640, pitchY: 68, cellW: 640, cellH: 42, top: 336 },
  plain: { name: "Plain control", rows: 0, cols: 0, pitchX: 1, pitchY: 1, cellW: 0, cellH: 0, top: 0 },
};

export const DEFAULT_SEED = 26;

/** Answers of searchLayout for the default seed, one letter per square. */
export const BAKED: Record<string, readonly string[]> = {
  "blocks:26": ["vpsi", "yigv", "gsyi", "vipg", "gyvs", "psgi", "yvpy"],
  "grid:26": ["spiviv", "gvysgp", "ypgivs", "vispgy", "gpvysi", "yisipg", "vpgvsy", "syiygi", "vgsvps", "ipygiy"],
};
const LETTER: Record<string, InkColor> = { i: "ink", v: "violet", s: "sky", g: "green", y: "yellow", p: "pink" };
const unpack = (row: string): InkColor[] => [...row].map((letter) => LETTER[letter]!);

const cache = new Map<string, ShirtDesign>();

export function createDesign(id: DesignId, seed: number = DEFAULT_SEED, version: ShirtVersion = SHIRT_VERSION): ShirtDesign {
  const cacheKey = `${id}:${seed}:${version}`;
  const hit = cache.get(cacheKey);
  if (hit) return hit;
  const spec = SPECS[id];
  const layout = BAKED[`${id}:${seed}`]?.map(unpack) ?? (spec.cols === 1 ? stripeOrder(spec.rows, seed) : spec.rows === 0 ? [] : searchLayout(spec.rows, spec.cols, seed));
  const originX = BODY.center - ((spec.cols - 1) * spec.pitchX) / 2;
  const originY = spec.top + spec.cellH / 2;
  const marks = layout.flatMap((colors, row) =>
    colors.map((color, col): Mark => ({
      id: `R${row + 1}C${col + 1}`,
      number: row * spec.cols + col + 1,
      row,
      col,
      color,
      rect: { x: originX + col * spec.pitchX - spec.cellW / 2, y: originY + row * spec.pitchY - spec.cellH / 2, w: spec.cellW, h: spec.cellH },
    })),
  );
  const design: ShirtDesign = {
    id, name: spec.name, version, seed, rows: spec.rows, cols: spec.cols,
    pitchX: spec.pitchX, pitchY: spec.pitchY, originX, originY, marks,
  };
  cache.set(cacheKey, design);
  return design;
}

// ------------------------------------------------------------------ layout
export const mismatches = (a: readonly unknown[], b: readonly unknown[]): number => a.reduce<number>((n, v, i) => n + (v === b[i] ? 0 : 1), 0);

/** Cost of two patches or rows that differ by 0, 1, 2 or 3 squares. */
const NEAR_MISS_COST = [60, 14, 3, 0.4];

/**
 * How confusable a layout is. Higher is better.
 * rowGap: fewest squares by which any two rows differ, also when one is mirrored.
 * patchGap: the same for every 2 x 3 patch against every other patch, mirrored and upside down.
 */
export function layoutStrength(layout: readonly (readonly InkColor[])[]): { rowGap: number; patchGap: number; nearMisses: number } {
  let nearMisses = 0;
  let rowGap = Infinity;
  const compareRows = (gap: number): void => {
    rowGap = Math.min(rowGap, gap);
    nearMisses += 2 * (NEAR_MISS_COST[gap] ?? 0);
  };
  layout.forEach((row, i) => {
    layout.forEach((other, j) => {
      if (i !== j) compareRows(mismatches(row, other));
      compareRows(mismatches(row, [...other].reverse()));
    });
  });
  const patches: InkColor[][] = [];
  const cols = layout[0]?.length ?? 0;
  for (let r = 0; r + 1 < layout.length; r++) {
    for (let c = 0; c + 2 < cols; c++) patches.push([...layout[r]!.slice(c, c + 3), ...layout[r + 1]!.slice(c, c + 3)]);
  }
  const flips = [[2, 1, 0, 5, 4, 3], [3, 4, 5, 0, 1, 2], [5, 4, 3, 2, 1, 0]];
  let patchGap = Infinity;
  const compare = (gap: number): void => {
    patchGap = Math.min(patchGap, gap);
    nearMisses += NEAR_MISS_COST[gap] ?? 0;
  };
  patches.forEach((p, i) => {
    patches.forEach((q, j) => {
      if (i !== j) compare(mismatches(p, q));
      for (const f of flips) compare(mismatches(p, f.map((k) => q[k])));
    });
  });
  return { rowGap, patchGap, nearMisses };
}

/**
 * Hill climbing: change one square at a time and keep the change when the layout gets no easier to confuse.
 * Slow (about a second), so the default seed's answer is stored in BAKED and a test proves it still matches.
 */
export function searchLayout(rows: number, cols: number, seed: number): InkColor[][] {
  const random = seededRandom(seed * 7919 + rows * 101 + cols);
  let best: InkColor[][] | null = null;
  let bestScore = -Infinity;
  for (let start = 0; start < 4; start++) {
    let layout: InkColor[][] | null = null;
    while (!layout) layout = randomLayout(rows, cols, random);
    let score = layoutScore(layout);
    for (let step = 0; step < 2500; step++) {
      const r = Math.floor(random() * rows);
      const c = Math.floor(random() * cols);
      const old = layout[r]![c]!;
      const next = COLOR_KEYS[Math.floor(random() * COLOR_KEYS.length)]!;
      if (next === old || touches(layout, r, c, next)) continue;
      layout[r]![c] = next;
      const changed = layoutScore(layout);
      if (changed >= score) score = changed;
      else layout[r]![c] = old;
    }
    if (score > bestScore) {
      bestScore = score;
      best = layout.map((row) => [...row]);
    }
  }
  if (!best) throw new Error(`No layout found for ${rows} x ${cols}`);
  return best;
}

function touches(layout: InkColor[][], r: number, c: number, color: InkColor): boolean {
  for (let dr = -1; dr <= 1; dr++) {
    for (let dc = -1; dc <= 1; dc++) if ((dr || dc) && layout[r + dr]?.[c + dc] === color) return true;
  }
  return false;
}

function layoutScore(layout: InkColor[][]): number {
  const counts = COLOR_KEYS.map((k) => layout.reduce((n, row) => n + row.filter((c) => c === k).length, 0));
  return -layoutStrength(layout).nearMisses - (Math.max(...counts) - Math.min(...counts)) * 4;
}

/** Random colors where no square shares a color with any of its eight neighbors. */
function randomLayout(rows: number, cols: number, random: () => number): InkColor[][] | null {
  const layout: InkColor[][] = [];
  for (let r = 0; r < rows; r++) {
    const row: InkColor[] = [];
    for (let c = 0; c < cols; c++) {
      const taken = new Set([row[c - 1], layout[r - 1]?.[c - 1], layout[r - 1]?.[c], layout[r - 1]?.[c + 1]]);
      const free = COLOR_KEYS.filter((k) => !taken.has(k));
      const pick = free[Math.floor(random() * free.length)];
      if (!pick) return null;
      row.push(pick);
    }
    layout.push(row);
  }
  return layout;
}

/** Stripe colors where every run of three is unique, read down or up. */
function stripeOrder(rows: number, seed: number): InkColor[][] {
  const random = seededRandom(seed * 104729 + rows);
  for (let attempt = 0; attempt < 20000; attempt++) {
    const order: InkColor[] = [];
    while (order.length < rows) {
      const free = COLOR_KEYS.filter((k) => k !== order.at(-1) && k !== order.at(-2));
      order.push(free[Math.floor(random() * free.length)]!);
    }
    const seen = new Set<string>();
    const unique = order.slice(0, -2).every((_, i) => {
      const run = order.slice(i, i + 3);
      const down = run.join();
      const up = [...run].reverse().join();
      if (seen.has(down) || seen.has(up)) return false;
      seen.add(down);
      return true;
    });
    if (unique) return order.map((c) => [c]);
  }
  throw new Error("No stripe order found");
}
