/** Finds how far a piece of the worn garment sits from its drawing, and how well the two agree once lined up. */
import { labAt, type Sheet } from "./flatten";

export interface Window { c: number; r: number; w: number; h: number }
export interface Match { dc: number; dr: number; fit: number }

/**
 * Agreement from -1 to 1, taken over lightness and color together, and over lightness alone. The better one counts,
 * so a repainted print can still match in shape: color has its own check.
 */
export function agreement(drawn: Sheet, worn: Sheet, w: Window, dc: number, dr: number): number | null {
  const sums = Array.from({ length: 3 }, () => ({ x: 0, y: 0, xx: 0, yy: 0, xy: 0 }));
  let n = 0;
  for (let r = w.r; r < w.r + w.h; r++) {
    for (let c = w.c; c < w.c + w.w; c++) {
      const a = labAt(drawn, c, r);
      const b = labAt(worn, c + dc, r + dr);
      if (!a || !b) continue;
      n++;
      ([[a.L, b.L], [a.a, b.a], [a.b, b.b]] as const).forEach(([x, y], i) => {
        const s = sums[i]!;
        s.x += x;
        s.y += y;
        s.xx += x * x;
        s.yy += y * y;
        s.xy += x * y;
      });
    }
  }
  if (n < w.w * w.h * 0.6) return null;
  const parts = sums.map((s) => ({ xy: s.xy - (s.x * s.y) / n, xx: s.xx - (s.x * s.x) / n, yy: s.yy - (s.y * s.y) / n }));
  const score = (list: typeof parts): number => {
    const [xy, xx, yy] = [list.reduce((t, p) => t + p.xy, 0), list.reduce((t, p) => t + p.xx, 0), list.reduce((t, p) => t + p.yy, 0)];
    return xx < 1e-7 || yy < 1e-7 ? 0 : xy / Math.sqrt(xx * yy);
  };
  return Math.max(score(parts), score(parts.slice(0, 1)));
}

/**
 * Shape alone, whatever the colors: the best agreement between any channel of the drawing and any channel of the
 * picture, counting reversed contrast too. A dark leaf on a light shirt stays a leaf when the shirt is dyed black.
 */
export function shapeAgreement(drawn: Sheet, worn: Sheet, w: Window, dc: number, dr: number): number {
  const pairs: [number[], number[]][] = [];
  for (let r = w.r; r < w.r + w.h; r++) {
    for (let c = w.c; c < w.c + w.w; c++) {
      const a = labAt(drawn, c, r);
      const b = labAt(worn, c + dc, r + dr);
      if (a && b) pairs.push([[a.L, a.a, a.b], [b.L, b.a, b.b]]);
    }
  }
  if (pairs.length < w.w * w.h * 0.6) return 0;
  const column = (side: 0 | 1, i: number): number[] => {
    const v = pairs.map((p) => p[side][i]!);
    const mean = v.reduce((x, y) => x + y, 0) / v.length;
    return v.map((x) => x - mean);
  };
  const power = (v: readonly number[]): number => v.reduce((s, x) => s + x * x, 0);
  const strongest = (side: 0 | 1): number[] => [0, 1, 2].map((i) => column(side, i)).reduce((a, b) => (power(b) > power(a) ? b : a));
  const [x, y] = [strongest(0), strongest(1)];
  const energy = Math.sqrt(power(x) * power(y));
  return energy < 1e-7 ? 0 : Math.abs(x.reduce((s, v, i) => s + v * y[i]!, 0)) / energy;
}

export function bestShape(drawn: Sheet, worn: Sheet, w: Window, reach: number): Match {
  let best: Match = { dc: 0, dr: 0, fit: 0 };
  for (let dr = -reach; dr <= reach; dr++) {
    for (let dc = -reach; dc <= reach; dc++) {
      const fit = shapeAgreement(drawn, worn, w, dc, dr);
      if (fit > best.fit) best = { dc, dr, fit };
    }
  }
  return best;
}

export function bestMatch(drawn: Sheet, worn: Sheet, w: Window, reach: number, around: { dc: number; dr: number } = { dc: 0, dr: 0 }): Match | null {
  let best: Match | null = null;
  for (let dr = around.dr - reach; dr <= around.dr + reach; dr++) {
    for (let dc = around.dc - reach; dc <= around.dc + reach; dc++) {
      const fit = agreement(drawn, worn, w, dc, dr);
      if (fit !== null && (!best || fit > best.fit)) best = { dc, dr, fit };
    }
  }
  return best;
}

/** How much a window varies, in OKLab units x 100. Plain fabric has next to nothing to match. */
export function contrast(s: Sheet, w: Window): number {
  const values: number[][] = [];
  for (let r = w.r; r < w.r + w.h; r++) {
    for (let c = w.c; c < w.c + w.w; c++) {
      const v = labAt(s, c, r);
      if (v) values.push([v.L, v.a, v.b]);
    }
  }
  if (values.length < 4) return 0;
  const spread = [0, 1, 2].map((i) => {
    const mean = values.reduce((t, v) => t + v[i]!, 0) / values.length;
    return values.reduce((t, v) => t + (v[i]! - mean) ** 2, 0) / values.length;
  });
  return 100 * Math.sqrt(spread.reduce((a, b) => a + b, 0));
}
