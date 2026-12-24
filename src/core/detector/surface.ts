/** A smooth map from print positions to picture positions, fitted so that a few bad marks cannot bend it. */
import type { Point } from "../domain";
import { median } from "../image/raster";

export interface Surface {
  at(col: number, row: number): Point;
  /** Picture movement per one column and per one row, at a print position. */
  slope(col: number, row: number): { perCol: Point; perRow: Point };
}

export interface Sample { col: number; row: number; p: Point }

type Term = { f(u: number, v: number): number; du(u: number, v: number): number; dv(u: number, v: number): number };
const TERMS: readonly Term[] = [
  { f: () => 1, du: () => 0, dv: () => 0 },
  { f: (u) => u, du: () => 1, dv: () => 0 },
  { f: (_u, v) => v, du: () => 0, dv: () => 1 },
  { f: (u, v) => u * v, du: (_u, v) => v, dv: (u) => u },
  { f: (u) => u * u, du: (u) => 2 * u, dv: () => 0 },
  { f: (_u, v) => v * v, du: () => 0, dv: (_u, v) => 2 * v },
  { f: (u) => u * u * u, du: (u) => 3 * u * u, dv: () => 0 },
  { f: (u, v) => u * v * v, du: (_u, v) => v * v, dv: (u, v) => 2 * u * v },
];

export function fitSurface(samples: readonly Sample[]): Surface | null {
  if (samples.length < 4) return null;
  const colMid = (Math.min(...samples.map((s) => s.col)) + Math.max(...samples.map((s) => s.col))) / 2;
  const rowMid = (Math.min(...samples.map((s) => s.row)) + Math.max(...samples.map((s) => s.row))) / 2;
  const cols = new Set(samples.map((s) => s.col)).size;
  const rows = new Set(samples.map((s) => s.row)).size;
  if (cols < 2 || rows < 2) return null;
  const terms = TERMS.filter((_, i) => i < 3 || (samples.length >= 14 && (i === 3 || (i === 4 && cols > 3) || (i === 5 && rows > 3) || (i === 6 && cols > 4) || (i === 7 && rows > 4 && samples.length > 20))) || (i === 3 && samples.length >= 7));
  let weights = samples.map(() => 1);
  let fit = { x: [] as number[], y: [] as number[] };
  const U = 2;
  const V = 4;
  const basis = samples.map((s) => terms.map((t) => t.f((s.col - colMid) / U, (s.row - rowMid) / V)));
  for (let pass = 0; pass < 6; pass++) {
    const x = solve(basis, samples.map((s) => s.p.x), weights);
    const y = solve(basis, samples.map((s) => s.p.y), weights);
    if (!x || !y) return null;
    fit = { x, y };
    const errors = basis.map((b, i) => Math.hypot(dot(b, x) - samples[i]!.p.x, dot(b, y) - samples[i]!.p.y));
    const scale = Math.max(0.4, median(errors) * 2.2);
    weights = errors.map((e) => 1 / (1 + (e / scale) ** 2));
  }
  const evaluate = (values: number[]): Point => ({ x: dot(values, fit.x), y: dot(values, fit.y) });
  return {
    at: (col, row) => evaluate(terms.map((t) => t.f((col - colMid) / U, (row - rowMid) / V))),
    slope: (col, row) => ({
      perCol: evaluate(terms.map((t) => t.du((col - colMid) / U, (row - rowMid) / V) / U)),
      perRow: evaluate(terms.map((t) => t.dv((col - colMid) / U, (row - rowMid) / V) / V)),
    }),
  };
}

const dot = (a: readonly number[], b: readonly number[]): number => a.reduce((s, v, i) => s + v * b[i]!, 0);

/** Weighted least squares by Gaussian elimination, with a whisper of damping for thin data. */
function solve(basis: readonly number[][], values: readonly number[], weights: readonly number[]): number[] | null {
  const n = basis[0]!.length;
  const m = Array.from({ length: n }, () => new Array<number>(n + 1).fill(0));
  basis.forEach((b, i) => {
    const w = weights[i]!;
    for (let r = 0; r < n; r++) {
      for (let c = 0; c < n; c++) m[r]![c]! += w * b[r]! * b[c]!;
      m[r]![n]! += w * b[r]! * values[i]!;
    }
  });
  for (let r = 3; r < n; r++) m[r]![r]! += 0.02;
  for (let c = 0; c < n; c++) {
    let pivot = c;
    for (let r = c + 1; r < n; r++) if (Math.abs(m[r]![c]!) > Math.abs(m[pivot]![c]!)) pivot = r;
    if (Math.abs(m[pivot]![c]!) < 1e-9) return null;
    [m[c], m[pivot]] = [m[pivot]!, m[c]!];
    for (let r = 0; r < n; r++) {
      if (r === c) continue;
      const k = m[r]![c]! / m[c]![c]!;
      for (let j = c; j <= n; j++) m[r]![j]! -= k * m[c]![j]!;
    }
  }
  return m.map((row, i) => row[n]! / row[i]!);
}
