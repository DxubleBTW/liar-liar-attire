/**
 * Works out which printed row and column each observed one really is.
 * Rows are free to appear twice, go missing, swap or mirror: the design's order is a gentle preference, never a rule,
 * because forcing the expected order would hide exactly the changes we look for.
 */
import type { InkColor, ShirtDesign } from "../shirt/design";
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

export type Labeled = Cell & { ink: InkColor };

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
      let agree = 0;
      let disagree = 0;
      for (const cell of cells) {
        const want = rows.has(cell.row) && cols.has(cell.col) ? truth(rows.get(cell.row)!, cols.get(cell.col)!) : undefined;
        if (want === cell.ink) agree++;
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

const sameInk = (cell: Labeled, want: InkColor | undefined): number => (want === undefined ? -0.6 : want === cell.ink ? 1 : -MISMATCH_COST);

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
