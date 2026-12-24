import type { Raster } from "./raster";

/** The coarse grid two pictures are compared on. */
export const PATCHES = { cols: 40, rows: 60 } as const;

/** Average of one channel over one patch. */
export function patchValue(image: Raster, x: number, y: number, channel: number): number {
  let sum = 0;
  for (let j = 0; j < 6; j++) for (let i = 0; i < 6; i++) {
    const col = Math.floor((x + (i + 0.5) / 6) * image.width / PATCHES.cols);
    const row = Math.floor((y + (j + 0.5) / 6) * image.height / PATCHES.rows);
    sum += image.data[(row * image.width + col) * 4 + channel]!;
  }
  return sum / 36;
}

/** Largest channel difference between two neighbouring patches of one surface. Light and folds change it slowly, a rim does not. */
const SMOOTH = 10;

/** Every patch we can walk to from the starting patches without crossing a rim. `lowest` is the last row we may enter. */
export function sameSurface(image: Raster, from: readonly (readonly [number, number])[], lowest: number = PATCHES.rows - 1): boolean[][] {
  const { cols, rows } = PATCHES;
  const values = Array.from({ length: rows }, (_, y) => Array.from({ length: cols }, (_, x) => [0, 1, 2].map((c) => patchValue(image, x, y, c))));
  const reached = values.map((row) => row.map(() => false));
  const queue: [number, number][] = [];
  const reach = (x: number, y: number): void => {
    reached[y]![x] = true;
    queue.push([x, y]);
  };
  for (const [x, y] of from) reach(x, y);
  for (let next = queue.pop(); next; next = queue.pop()) {
    const [x, y] = next;
    for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]] as const) {
      const there = y + dy <= lowest ? values[y + dy]?.[x + dx] : undefined;
      if (there && !reached[y + dy]![x + dx] && there.every((v, c) => Math.abs(v - values[y]![x]![c]!) <= SMOOTH)) reach(x + dx, y + dy);
    }
  }
  return reached;
}
