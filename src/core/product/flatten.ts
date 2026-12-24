/** Lays the worn garment flat again, so it can be compared with the real drawing square by square. */
import { linearToOklab, toLinear, type Oklab, type Rgb } from "../image/color";
import { median, type Raster } from "../image/raster";
import { divide, pixelAt } from "../detector/light";
import { BODY, FABRIC } from "../shirt/design";
import { hexToRgb } from "../image/color";
import type { Calibration } from "./calibrate";

/** Garment units between samples. About three picture pixels. */
export const STEP = 8;
const WHITE = hexToRgb(FABRIC).map(toLinear) as unknown as Rgb;

export interface Sheet {
  cols: number;
  rows: number;
  left: number;
  top: number;
  /** L, a, b per sample. NaN where the garment is covered or out of the picture. */
  lab: Float32Array;
}

export const labAt = (s: Sheet, c: number, r: number): Oklab | null => {
  if (c < 0 || r < 0 || c >= s.cols || r >= s.rows) return null;
  const i = (r * s.cols + c) * 3;
  return Number.isNaN(s.lab[i]!) ? null : { L: s.lab[i]!, a: s.lab[i + 1]!, b: s.lab[i + 2]! };
};

function sheet(box: { left: number; right: number; top: number; bottom: number }, read: (gx: number, gy: number) => Oklab | null): Sheet {
  const cols = Math.max(1, Math.floor((box.right - box.left) / STEP));
  const rows = Math.max(1, Math.floor((box.bottom - box.top) / STEP));
  const lab = new Float32Array(cols * rows * 3).fill(Number.NaN);
  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < cols; c++) {
      const v = read(box.left + (c + 0.5) * STEP, box.top + (r + 0.5) * STEP);
      if (v) lab.set([v.L, v.a, v.b], (r * cols + c) * 3);
    }
  }
  return { cols, rows, left: box.left, top: box.top, lab };
}

/** Color of the picture at a garment point, with this body's light removed. */
export function wornLab(image: Raster, cal: Calibration, gx: number, gy: number): Oklab | null {
  const p = cal.at(gx, gy);
  const samples = [[-0.7, -0.7], [0.7, -0.7], [-0.7, 0.7], [0.7, 0.7]].map(([dx, dy]) => pixelAt(image, p.x + dx!, p.y + dy!)).filter((c): c is Rgb => c !== null);
  if (samples.length < 4) return null;
  const mean = [0, 1, 2].map((i) => samples.reduce((s, c) => s + c[i]!, 0) / 4) as unknown as Rgb;
  const [r, g, b] = divide(mean, cal.light(gx, gy));
  return linearToOklab(r * WHITE[0], g * WHITE[1], b * WHITE[2]);
}

export const wornSheet = (image: Raster, cal: Calibration, box: Parameters<typeof sheet>[0]): Sheet =>
  sheet(box, (gx, gy) => (cal.covered(gx, gy) ? null : wornLab(image, cal, gx, gy)));

/**
 * The same samples from the real drawing. Each one averages a small square, as a camera would.
 * With a stretch, the drawing is pulled down from the shoulder first. With a zoom, it is scaled around the middle of the box.
 */
export function drawnSheet(flat: Raster, scale: number, box: Parameters<typeof sheet>[0], stretch = 1, zoom = { wide: 1, tall: 1 }): Sheet {
  const [midX, midY] = [(box.left + box.right) / 2, (box.top + box.bottom) / 2];
  const half = Math.max(1, Math.round((STEP * scale) / 2));
  return sheet(box, (gx, gy) => {
    let [r, g, b, a] = [0, 0, 0, 0];
    const [x0, y0] = [midX + (gx - midX) / zoom.wide, midY + (gy - midY) / zoom.tall];
    const cx = Math.round(x0 * scale);
    const cy = Math.round((BODY.shoulderY + (y0 - BODY.shoulderY) / stretch) * scale);
    for (let y = cy - half; y < cy + half; y++) {
      for (let x = cx - half; x < cx + half; x++) {
        if (x < 0 || y < 0 || x >= flat.width || y >= flat.height) continue;
        const p = (y * flat.width + x) * 4;
        if (flat.data[p + 3]! < 128) continue;
        r += toLinear(flat.data[p]!);
        g += toLinear(flat.data[p + 1]!);
        b += toLinear(flat.data[p + 2]!);
        a++;
      }
    }
    return a === 0 ? null : linearToOklab(r / a, g / a, b / a);
  });
}

/** Shade changes lightness most, so lightness counts for less when we ask whether two colors are the same dye. */
export const dyeDistance = (p: Oklab, q: Oklab): number => 100 * Math.hypot((p.L - q.L) * 0.6, p.a - q.a, p.b - q.b);

export interface Dye { lab: Oklab; share: number }

/** The few colors a garment is made of, largest first. */
export function dyesOf(labs: readonly Oklab[], minShare = 0.08, reach = 9): Dye[] {
  let left = [...labs];
  const dyes: Dye[] = [];
  while (left.length > labs.length * minShare && dyes.length < 5) {
    // Start from the sample with the most neighbors, then settle on the middle of its group.
    const probes = left.filter((_, i) => i % Math.max(1, Math.floor(left.length / 60)) === 0);
    const seed = probes.map((p) => ({ p, n: left.reduce((n, l) => n + (dyeDistance(l, p) < reach ? 1 : 0), 0) })).reduce((a, b) => (b.n > a.n ? b : a)).p;
    const group = left.filter((l) => dyeDistance(l, seed) < reach);
    if (group.length < labs.length * minShare) break;
    dyes.push({ lab: middle(group), share: group.length / labs.length });
    left = left.filter((l) => dyeDistance(l, seed) >= reach);
  }
  return dyes;
}

export const middle = (labs: readonly Oklab[]): Oklab => ({ L: median(labs.map((l) => l.L)), a: median(labs.map((l) => l.a)), b: median(labs.map((l) => l.b)) });

export function* labsOf(s: Sheet): Iterable<Oklab> {
  for (let i = 0; i < s.lab.length; i += 3) if (!Number.isNaN(s.lab[i]!)) yield { L: s.lab[i]!, a: s.lab[i + 1]!, b: s.lab[i + 2]! };
}
