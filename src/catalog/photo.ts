/**
 * Turns a flat product drawing into a picture that looks like a shop photo: folds, shaded edges, the inside of the
 * collar and a soft shadow. A try-on engine expects a product photo, and it has to see that this is a T-shirt.
 * Only grey light is added. Colors, print and proportions stay those of the drawing, which the checker compares with.
 */
import { fromLinear, toLinear } from "@/core/image/color";
import { clamp, createRaster, type Raster } from "@/core/image/raster";
import { BODY, CANVAS } from "@/core/shirt/design";
import { NECK } from "@/core/shirt/shapes";

const BACKDROP = 244;
const LINEAR = Float64Array.from({ length: 256 }, (_, v) => toLinear(v));
/** A crease from one point to another, in garment units. Depth above 0 is a valley, below 0 a ridge. */
type Crease = readonly [x0: number, y0: number, x1: number, y1: number, width: number, depth: number];
const HALF: readonly Crease[] = [
  // From the armpit towards the middle, as cotton does when it hangs.
  [1030, 452, 846, 640, 26, 1], [1036, 520, 900, 760, 34, 0.8], [1010, 430, 800, 500, 22, 0.55],
  // Down the lower body.
  [900, 860, 928, 1310, 42, 0.75], [770, 960, 752, 1320, 48, 0.6], [1002, 700, 990, 1240, 30, 0.6],
  // Across the sleeve, and the dip where it is sewn on.
  [1040, 300, 1130, 480, 20, 0.7], [1090, 330, 1160, 440, 16, 0.5], [884, 150, 1030, 430, 18, 0.7],
];
/** The left side is not a mirror image. Real fabric never is. */
const CREASES: readonly Crease[] = [
  ...HALF,
  ...HALF.map(([x0, y0, x1, y1, w, d], i): Crease => [1300 - x0 - 6 * (i % 3), y0 + 14 * (i % 2), 1300 - x1 + 18 * ((i % 3) - 1), y1 - 22 * (i % 2), w * (i % 2 ? 1.15 : 0.9), d * (i % 2 ? 0.8 : 1)]),
  [560, 640, 700, 1010, 60, 0.35],
];

/** Garment units between two samples of the fold light. Folds are soft, so this is plenty. */
const GRID = 5;
const [GRID_COLS, GRID_ROWS] = [Math.ceil(CANVAS.width / GRID) + 2, Math.ceil(CANVAS.height / GRID) + 2];
let folds: Float32Array | undefined;

/** How much light the folds let through at each grid point. The same for every garment, so it is worked out once. */
function foldLight(): Float32Array {
  if (folds) return folds;
  const h = new Float32Array(GRID_COLS * GRID_ROWS);
  for (let r = 0; r < GRID_ROWS; r++) for (let c = 0; c < GRID_COLS; c++) h[r * GRID_COLS + c] = 5 * Math.sin((c * GRID) / 97 + (r * GRID) / 260) + 4 * Math.sin((r * GRID) / 143 - (c * GRID) / 310);
  for (const [x0, y0, x1, y1, width, depth] of CREASES) {
    const [dx, dy, reach] = [x1 - x0, y1 - y0, width * 3];
    for (let r = Math.max(0, Math.floor((Math.min(y0, y1) - reach) / GRID)); r < Math.min(GRID_ROWS, (Math.max(y0, y1) + reach) / GRID); r++) {
      for (let c = Math.max(0, Math.floor((Math.min(x0, x1) - reach) / GRID)); c < Math.min(GRID_COLS, (Math.max(x0, x1) + reach) / GRID); c++) {
        const [px, py] = [c * GRID - x0, r * GRID - y0];
        const t = clamp((px * dx + py * dy) / (dx * dx + dy * dy), 0, 1);
        const off = Math.hypot(px - t * dx, py - t * dy);
        h[r * GRID_COLS + c]! -= depth * width * Math.exp(-(off * off) / (2 * width * width)) * Math.sin(Math.PI * (0.12 + 0.76 * t));
      }
    }
  }
  folds = h.map((_, i) => {
    const [r, c] = [Math.floor(i / GRID_COLS), i % GRID_COLS];
    const at = (row: number, col: number): number => h[clamp(row, 0, GRID_ROWS - 1) * GRID_COLS + clamp(col, 0, GRID_COLS - 1)]!;
    // Light comes from the upper left. A slope that faces it is bright, one that turns away is dark.
    const [sx, sy] = [(at(r, c + 1) - at(r, c - 1)) / (2 * GRID), (at(r + 1, c) - at(r - 1, c)) / (2 * GRID)];
    return clamp(1 - 0.4 * (sx * 0.8 + sy * 0.6), 0.7, 1.18);
  });
  return folds;
}

function foldAt(gx: number, gy: number): number {
  const light = foldLight();
  const [x, y] = [gx / GRID, gy / GRID];
  const [c, r] = [Math.floor(x), Math.floor(y)];
  const [u, v] = [x - c, y - r];
  const at = (row: number, col: number): number => light[row * GRID_COLS + col]!;
  return (at(r, c) * (1 - u) + at(r, c + 1) * u) * (1 - v) + (at(r + 1, c) * (1 - u) + at(r + 1, c + 1) * u) * v;
}

/** Pixels to the nearest edge of the garment, up to `reach`. */
function edgeDistance(alpha: Uint8Array, width: number, height: number, reach: number): Float32Array {
  const d = new Float32Array(width * height);
  for (let i = 0; i < d.length; i++) d[i] = alpha[i] ? reach : 0;
  const pass = (x: number, y: number, around: readonly (readonly [number, number, number])[]): void => {
    const i = y * width + x;
    if (!d[i]) return;
    for (const [dx, dy, cost] of around) {
      const [nx, ny] = [x + dx, y + dy];
      d[i] = Math.min(d[i]!, (nx < 0 || ny < 0 || nx >= width || ny >= height ? 0 : d[ny * width + nx]!) + cost);
    }
  };
  for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) pass(x, y, [[-1, 0, 1], [0, -1, 1], [-1, -1, 1.414], [1, -1, 1.414]]);
  for (let y = height - 1; y >= 0; y--) for (let x = width - 1; x >= 0; x--) pass(x, y, [[1, 0, 1], [0, 1, 1], [1, 1, 1.414], [-1, 1, 1.414]]);
  return d;
}

function blurred(mask: Float32Array, width: number, height: number, radius: number): Float32Array {
  let from = mask;
  for (let round = 0; round < 2; round++) for (const [step, count, lines, lineStep] of [[1, width, height, width], [width, height, width, 1]] as const) {
    const to = new Float32Array(from.length);
    for (let l = 0; l < lines; l++) {
      let sum = 0;
      const at = (k: number): number => from[l * lineStep + clamp(k, 0, count - 1) * step]!;
      for (let k = -radius; k <= radius; k++) sum += at(k);
      for (let k = 0; k < count; k++) {
        to[l * lineStep + k * step] = sum / (2 * radius + 1);
        sum += at(k + radius + 1) - at(k - radius);
      }
    }
    from = to;
  }
  return from;
}

/** `flat` is the drawing with a see-through background, `scale` its pixels per garment unit. The result is opaque. */
export function productPhoto(flat: Raster, scale: number, fabric: readonly [number, number, number]): Raster {
  const { width, height } = flat;
  const out = createRaster(width, height, [BACKDROP, BACKDROP, BACKDROP, 255]);
  const alpha = new Uint8Array(width * height);
  for (let i = 0; i < alpha.length; i++) alpha[i] = flat.data[i * 4 + 3]! > 127 ? 1 : 0;
  const put = (i: number, rgb: readonly number[], light: number): void => {
    for (let c = 0; c < 3; c++) out.data[i * 4 + c] = Math.round(fromLinear(clamp(LINEAR[rgb[c]!]! * light, 0, 1)));
  };

  // A soft shadow on the backdrop, a little below the garment.
  const drop = Math.round(14 * scale);
  const shadow = blurred(Float32Array.from(alpha), width, height, Math.round(16 * scale));
  for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) {
    const under = shadow[clamp(y - drop, 0, height - 1) * width + x]!;
    put(y * width + x, [BACKDROP, BACKDROP, BACKDROP], 1 - 0.34 * under);
  }

  // The inside of the back, seen through the neck opening.
  const [backTop, collar] = [NECK.y, 22];
  for (let y = Math.floor((backTop - 4) * scale); y < NECK.depth * scale; y++) for (let x = Math.floor(NECK.left * scale); x < NECK.right * scale; x++) {
    const i = y * width + x;
    if (y < 0 || alpha[i]) continue;
    const [gx, gy] = [x / scale, y / scale];
    const across = (gx - BODY.center) / ((NECK.right - NECK.left) / 2);
    const back = backTop + 26 * (1 - across * across);
    if (gy < back) continue;
    put(i, fabric, gy < back + collar ? 0.62 : 0.4 + 0.12 * clamp((gy - back) / 90, 0, 1));
  }

  const edge = edgeDistance(alpha, width, height, 60 * scale);
  for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) {
    const i = y * width + x;
    if (!alpha[i]) continue;
    const [gx, gy] = [x / scale, y / scale];
    const rim = 1 - 0.3 * Math.exp(-edge[i]! / (13 * scale));
    const rgb = [flat.data[i * 4]!, flat.data[i * 4 + 1]!, flat.data[i * 4 + 2]!];
    put(i, rgb, 0.95 * foldAt(gx, gy) * rim);
  }
  return out;
}
