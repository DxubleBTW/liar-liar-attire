/** Links neighboring patches into rows and columns, using each patch's own size and tilt as the ruler. */
import type { Point } from "../domain";
import { median } from "../image/raster";
import type { ShirtDesign } from "../shirt/design";
import type { Blob } from "./segment";

export interface Cell { row: number; col: number; blob: Blob }

interface Link { to: number; dRow: number; dCol: number }

export function buildLattice(blobs: readonly Blob[], design: ShirtDesign): Cell[] {
  const first = design.marks[0];
  if (!first) return [];
  const stepX = design.pitchX / first.rect.w;
  const stepY = design.pitchY / first.rect.h;
  let best: Cell[] = [];
  for (const size of sizeGuesses(blobs)) {
    const near = blobs.filter((b) => ratio(sideOf(b), size) < 1.75);
    const cells = largestSheet(near, stepX, stepY);
    const score = (c: readonly Cell[]): number => c.filter((x) => !x.blob.dark).length + 0.4 * c.length;
    if (score(cells) > score(best)) best = cells;
  }
  return best;
}

const sideOf = (b: Blob): number => Math.sqrt(Math.abs(b.across.x * b.down.y - b.across.y * b.down.x));
const ratio = (a: number, b: number): number => (a > b ? a / b : b / a);

/** The most common patch sizes, so a doorframe or a trouser leg cannot set the scale. */
function sizeGuesses(blobs: readonly Blob[]): number[] {
  const sizes = blobs.map(sideOf);
  const votes = sizes.map((s) => ({ s, n: sizes.filter((t, i) => ratio(s, t) < 1.25 && !blobs[i]!.dark).length }));
  const picked: number[] = [];
  for (const { s } of votes.sort((a, b) => b.n - a.n)) {
    if (picked.every((p) => ratio(p, s) > 1.4)) picked.push(s);
    if (picked.length === 3) break;
  }
  return picked;
}

function largestSheet(blobs: readonly Blob[], stepX: number, stepY: number): Cell[] {
  // A squeezed or stretched patch would point its ruler wrong, so blend each one with its neighbors.
  const rulers = blobs.map((b) => {
    const close = blobs.filter((o) => Math.hypot(o.center.x - b.center.x, o.center.y - b.center.y) < sideOf(b) * 3.2);
    const pick = (get: (o: Blob) => number): number => median(close.map(get));
    return {
      right: { x: pick((o) => o.across.x) * stepX, y: (pick((o) => o.across.y) * 0.5 + b.across.y * 0.5) * stepX },
      down: { x: (pick((o) => o.down.x) * 0.5 + b.down.x * 0.5) * stepY, y: pick((o) => o.down.y) * stepY },
    };
  });
  const links: Link[][] = blobs.map(() => []);
  const connect = (axis: "right" | "down", steps: number): void => {
    blobs.forEach((b, i) => {
      const dRow = axis === "down" ? steps : 0;
      const dCol = axis === "right" ? steps : 0;
      if (links[i]!.some((l) => (axis === "down" ? l.dRow > 0 && l.dCol === 0 : l.dCol > 0 && l.dRow === 0))) return;
      const ruler = rulers[i]![axis];
      const j = closest(blobs, i, { x: b.center.x + ruler.x * steps, y: b.center.y + ruler.y * steps }, Math.hypot(ruler.x, ruler.y) * (0.34 + 0.06 * steps));
      if (j < 0) return;
      const back = rulers[j]![axis];
      const home = { x: blobs[j]!.center.x - back.x * steps, y: blobs[j]!.center.y - back.y * steps };
      if (closest(blobs, j, home, Math.hypot(back.x, back.y) * (0.38 + 0.06 * steps)) !== i) return;
      links[i]!.push({ to: j, dRow, dCol });
      links[j]!.push({ to: i, dRow: -dRow, dCol: -dCol });
    });
  };
  /** On a turned body one column can be twice as wide as the next. The two squares themselves then say how far apart they should be. */
  const connectPairs = (axis: "right" | "down"): void => {
    const next = (l: Link, way: 1 | -1): boolean => (axis === "down" ? Math.sign(l.dRow) === way && l.dCol === 0 : Math.sign(l.dCol) === way && l.dRow === 0);
    const partner = (i: number, way: 1 | -1): number => {
      const [side, step] = axis === "right" ? (["across", stepX] as const) : (["down", stepY] as const);
      const miss = blobs.map((o, j) => {
        const [x, y] = [way * step * (blobs[i]![side].x + o[side].x) / 2, way * step * (blobs[i]![side].y + o[side].y) / 2];
        return j === i ? Infinity : Math.hypot(o.center.x - blobs[i]!.center.x - x, o.center.y - blobs[i]!.center.y - y) / Math.hypot(x, y);
      });
      const best = miss.indexOf(Math.min(...miss));
      return best >= 0 && miss[best]! < 0.25 ? best : -1;
    };
    blobs.forEach((_, i) => {
      if (links[i]!.some((l) => next(l, 1))) return;
      const j = partner(i, 1);
      if (j < 0 || links[j]!.some((l) => next(l, -1)) || partner(j, -1) !== i) return;
      const [dRow, dCol] = axis === "down" ? [1, 0] : [0, 1];
      links[i]!.push({ to: j, dRow, dCol });
      links[j]!.push({ to: i, dRow: -dRow, dCol: -dCol });
    });
  };
  for (const steps of [1, 2, 3]) {
    connect("right", steps);
    connect("down", steps);
    if (steps === 1) (["right", "down"] as const).forEach(connectPairs);
  }

  const place = new Map<number, { row: number; col: number }>();
  let largest: number[] = [];
  blobs.forEach((_, start) => {
    if (place.has(start)) return;
    place.set(start, { row: 0, col: 0 });
    const queue = [start];
    for (let q = 0; q < queue.length; q++) {
      const at = place.get(queue[q]!)!;
      for (const link of links[queue[q]!]!) {
        if (place.has(link.to)) continue;
        place.set(link.to, { row: at.row + link.dRow, col: at.col + link.dCol });
        queue.push(link.to);
      }
    }
    if (queue.length > largest.length) largest = queue;
  });
  // Two patches can claim one place when a link was wrong. Keep the one closer to its neighbors' size.
  const typical = median(largest.map((i) => sideOf(blobs[i]!)));
  const byPlace = new Map<string, Cell>();
  for (const i of largest) {
    const cell = { ...place.get(i)!, blob: blobs[i]! };
    const key = `${cell.row},${cell.col}`;
    const rival = byPlace.get(key);
    if (!rival || ratio(sideOf(cell.blob), typical) < ratio(sideOf(rival.blob), typical)) byPlace.set(key, cell);
  }
  return [...byPlace.values()];
}

function closest(blobs: readonly Blob[], self: number, p: Point, within: number): number {
  let best = -1;
  let bestD = within;
  blobs.forEach((b, i) => {
    if (i === self) return;
    const d = Math.hypot(b.center.x - p.x, b.center.y - p.y);
    if (d < bestD) {
      bestD = d;
      best = i;
    }
  });
  return best;
}
