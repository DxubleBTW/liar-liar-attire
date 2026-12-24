/**
 * Works out which printed row and column each observed one really is.
 * Rows are free to appear twice, go missing, swap or mirror: the design's order is a gentle preference, never a rule,
 * because forcing the expected order would hide exactly the changes we look for.
 */
import { colorDistance, type Oklab } from "../image/color";
import { median } from "../image/raster";
import { COLOR_KEYS, type InkColor, type ShirtDesign } from "../shirt/design";
import type { Cell } from "./lattice";

export interface Alignment {
  /** Observed lattice row to printed row. Same for columns. Unknown lines are absent. */
  rows: Map<number, number>;
  cols: Map<number, number>;
  mirrored: boolean;
  /** Where the lattice starts when most of the shirt is in place. */
  rowOffset: number;
  colOffset: number;
  agree: number;
  disagree: number;
}

/** A patch with the inks it could be. Two when they look alike in this picture. */
export type Labeled = Cell & { inks: ReadonlySet<InkColor> };

export type Palette = Record<InkColor, Oklab>;

const JUMP_COST = 2.6;
const MISMATCH_COST = 1.25;

export function align(cells: readonly Labeled[], design: ShirtDesign): Alignment | null {
  if (cells.length === 0 || design.cols < 2) return null;
  const truth = (r: number, c: number): InkColor | undefined => (c < 0 || c >= design.cols ? undefined : design.marks[r * design.cols + c]?.color);
  const colsSeen = lines(cells, "col");
  let best: { alignment: Alignment; score: number } | null = null;
  for (const mirrored of [false, true]) {
    for (let shift = -colsSeen[0]! - (colsSeen.length - 1); shift <= design.cols - 1 - colsSeen[0]!; shift++) {
      const width = colsSeen.at(-1)! + shift - Math.max(0, design.cols - 1);
      if (width > 1 || colsSeen[0]! + shift < -1) continue;
      let cols = new Map(colsSeen.map((c) => [c, mirrored ? design.cols - 1 - (c + shift) : c + shift]));
      let rows = matchLines(cells, "row", design.rows, (cell, r) => sameInk(cell, truth(r, cols.get(cell.col)!)), 1);
      cols = matchLines(cells, "col", design.cols, (cell, c) => sameInk(cell, rows.has(cell.row) ? truth(rows.get(cell.row)!, c) : undefined), mirrored ? -1 : 1);
      rows = matchLines(cells, "row", design.rows, (cell, r) => sameInk(cell, cols.has(cell.col) ? truth(r, cols.get(cell.col)!) : undefined), 1);
      rows = dropWeakJumps(cells, "row", design.rows, design.cols, rows, 1, (cell, r) => sameInk(cell, cols.has(cell.col) ? truth(r, cols.get(cell.col)!) : undefined) > 0);
      cols = dropWeakJumps(cells, "col", design.cols, design.rows, cols, mirrored ? -1 : 1, (cell, c) => sameInk(cell, rows.has(cell.row) ? truth(rows.get(cell.row)!, c) : undefined) > 0);
      let agree = 0;
      let disagree = 0;
      for (const cell of cells) {
        const want = rows.has(cell.row) && cols.has(cell.col) ? truth(rows.get(cell.row)!, cols.get(cell.col)!) : undefined;
        if (want && cell.inks.has(want)) agree++;
        else disagree++;
      }
      const score = agree - disagree * MISMATCH_COST - (jumps(rows, 1) + jumps(cols, mirrored ? -1 : 1)) * 1.2 - (mirrored ? 1.5 : 0);
      if (!best || score > best.score) {
        best = {
          score,
          alignment: { rows, cols, mirrored, rowOffset: commonOffset(rows, 1), colOffset: commonOffset(cols, mirrored ? -1 : 1), agree, disagree },
        };
      }
    }
  }
  return best?.alignment ?? null;
}

const sameInk = (cell: Labeled, want: InkColor | undefined): number => (want === undefined ? -0.6 : cell.inks.has(want) ? 1 : -MISMATCH_COST);

/**
 * Finds where the print sits without trusting its colors. In the right place, squares that share an ink share a look,
 * whatever that look has become. Returns what each ink looks like now, or null when no place stands out.
 */
export function relearnPalette(cells: readonly (Cell & { lab: Oklab })[], design: ShirtDesign, original: Palette): Palette | null {
  if (cells.length < design.marks.length * 0.5) return null;
  const rowsSeen = lines(cells, "row");
  const colsSeen = lines(cells, "col");
  const center = mean(cells.map((c) => c.lab));
  const total = cells.reduce((s, c) => s + square(c.lab, center), 0) / (cells.length - 1);
  if (total < 0.0012) return null;
  const tries: { score: number; groups: Map<InkColor, Oklab[]> }[] = [];
  for (const mirrored of [false, true]) {
    for (let dr = -rowsSeen.at(-1)!; dr <= design.rows - 1 - rowsSeen[0]!; dr++) {
      for (let dc = -colsSeen.at(-1)!; dc <= design.cols - 1 - colsSeen[0]!; dc++) {
        const groups = new Map<InkColor, Oklab[]>();
        let placed = 0;
        for (const cell of cells) {
          const col = mirrored ? design.cols - 1 - (cell.col + dc) : cell.col + dc;
          const row = cell.row + dr;
          const want = col < 0 || col >= design.cols ? undefined : design.marks[row * design.cols + col]?.color;
          if (!want) continue;
          placed++;
          const group = groups.get(want);
          if (group) group.push(cell.lab);
          else groups.set(want, [cell.lab]);
        }
        if (placed < cells.length * 0.85) continue;
        let within = 0;
        for (const group of groups.values()) {
          const m = mean(group);
          within += group.reduce((s, lab) => s + square(lab, m), 0);
        }
        tries.push({ score: 1 - within / Math.max(1, placed - groups.size) / total, groups });
      }
    }
  }
  tries.sort((a, b) => b.score - a.score);
  const [best, next] = tries;
  if (!best || best.score < 0.6 || best.score - (next?.score ?? 0) < 0.18) return null;
  return Object.fromEntries(COLOR_KEYS.map((ink) => {
    const group = best.groups.get(ink);
    return [ink, group ? { L: median(group.map((g) => g.L)), a: median(group.map((g) => g.a)), b: median(group.map((g) => g.b)) } : original[ink]];
  })) as Palette;
}

/** The nearest inks. A second one counts when it is about as close. */
export function namesFor(lab: Oklab, palette: Palette): ReadonlySet<InkColor> {
  const ranked = COLOR_KEYS.map((ink) => ({ ink, d: colorDistance(lab, palette[ink]) })).sort((a, b) => a.d - b.d);
  return new Set(ranked.filter((r) => r.d <= ranked[0]!.d + 2.5).map((r) => r.ink));
}

const square = (a: Oklab, b: Oklab): number => (a.L - b.L) ** 2 + (a.a - b.a) ** 2 + (a.b - b.b) ** 2;
const mean = (labs: readonly Oklab[]): Oklab => {
  const sum = labs.reduce((s, l) => ({ L: s.L + l.L, a: s.a + l.a, b: s.b + l.b }), { L: 0, a: 0, b: 0 });
  return { L: sum.L / labs.length, a: sum.a / labs.length, b: sum.b / labs.length };
};

const lines = (cells: readonly Cell[], axis: "row" | "col"): number[] => [...new Set(cells.map((c) => c[axis]))].sort((a, b) => a - b);

/** Best printed line for every observed line. Breaking the design's sequence costs a little, so it needs evidence. */
function matchLines(cells: readonly Labeled[], axis: "row" | "col", count: number, score: (cell: Labeled, line: number) => number, direction: 1 | -1): Map<number, number> {
  const seen = lines(cells, axis);
  const table: { total: number; from: number }[][] = [];
  seen.forEach((line, i) => {
    const members = cells.filter((c) => c[axis] === line);
    const gap = i === 0 ? 1 : line - seen[i - 1]!;
    table.push(
      Array.from({ length: count }, (_, t) => {
        const own = members.reduce((s, c) => s + score(c, t), 0);
        if (i === 0) return { total: own, from: -1 };
        let best = { total: -Infinity, from: -1 };
        table[i - 1]!.forEach((prev, p) => {
          const total = prev.total + own - (t === p + gap * direction ? 0 : JUMP_COST);
          if (total > best.total) best = { total, from: p };
        });
        return best;
      }),
    );
  });
  const result = new Map<number, number>();
  const last = table.at(-1);
  if (!last) return result;
  let at = last.reduce((b, v, i) => (v.total > last[b]!.total ? i : b), 0);
  for (let i = seen.length - 1; i >= 0; i--) {
    result.set(seen[i]!, at);
    at = table[i]![at]!.from;
  }
  return result;
}

/**
 * A line that breaks the sequence needs three clear witnesses. Otherwise a strap or a bag could pass for a moved row.
 * The first and last line in view need a nearly full line of them: that is where the collar's grey patches, a strap
 * or the edge of the picture sit.
 */
function dropWeakJumps(cells: readonly Labeled[], axis: "row" | "col", count: number, across: number, map: Map<number, number>, direction: 1 | -1, fits: (cell: Labeled, line: number) => boolean): Map<number, number> {
  const offset = commonOffset(map, direction);
  const kept = new Map<number, number>();
  const [first, last] = [Math.min(...map.keys()), Math.max(...map.keys())];
  for (const [seen, line] of map) {
    const expected = seen * direction + offset;
    const members = cells.filter((c) => c[axis] === seen);
    const witnesses = members.filter((c) => fits(c, line)).length;
    const inside = expected >= 0 && expected < count;
    if (line === expected || (witnesses >= (inside && seen !== first && seen !== last ? 3 : Math.max(3, across * 0.8)) && witnesses >= members.length * 0.75)) kept.set(seen, line);
    else if (inside) kept.set(seen, expected);
  }
  return kept;
}

function jumps(map: ReadonlyMap<number, number>, direction: 1 | -1): number {
  const entries = [...map.entries()].sort((a, b) => a[0] - b[0]);
  return entries.slice(1).filter(([seen, line], i) => line - entries[i]![1] !== (seen - entries[i]![0]) * direction).length;
}

/** The offset most lines agree on. Lines with another offset have moved. */
function commonOffset(map: ReadonlyMap<number, number>, direction: 1 | -1): number {
  const votes = new Map<number, number>();
  for (const [seen, line] of map) {
    const offset = line - seen * direction;
    votes.set(offset, (votes.get(offset) ?? 0) + 1);
  }
  return [...votes.entries()].sort((a, b) => b[1] - a[1] || Math.abs(a[0]) - Math.abs(b[0]))[0]?.[0] ?? 0;
}
