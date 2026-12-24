/** Finds solid patches of ink in a picture: saturated color or near-black, on lighter fabric. */
import { linearToOklab, toLinear, type Rgb } from "../image/color";
import type { Raster } from "../image/raster";
import type { Point, Quad } from "../domain";

export interface Blob {
  /** True for near-black ink, false for a saturated color. */
  dark: boolean;
  area: number;
  center: Point;
  quad: Quad;
  /** Average side vectors of the quad: along the top edge, and down the left edge. */
  across: Point;
  down: Point;
  /** Share of the quad that is really ink. Numerals leave holes, so about 0.8 is normal. */
  fill: number;
  /** Average color in linear light. */
  color: Rgb;
}

const NOT_INK = 0;
const COLORED = 1;
const DARK = 2;

/** Per-pixel lightness, color strength and hue, corrected by an estimate of the light. */
export interface PixelMap {
  width: number;
  height: number;
  kind: Uint8Array;
  hue: Float32Array;
  /** Set by mapContrast: corrected L, a, b per pixel. Patches are then split by color difference instead of hue. */
  lab?: Float32Array;
}

/**
 * Color strength is chroma divided by lightness: shade lowers both together, so their ratio holds.
 * Skin is saturated enough to confuse this in warm light, so its narrow hue band needs more strength.
 */
export function mapPixels(image: Raster, light: Rgb): PixelMap {
  const { width, height, data } = image;
  const kind = new Uint8Array(width * height);
  const hue = new Float32Array(width * height);
  for (let i = 0, p = 0; i < kind.length; i++, p += 4) {
    const { L, a, b } = linearToOklab(toLinear(data[p]!) / light[0], toLinear(data[p + 1]!) / light[1], toLinear(data[p + 2]!) / light[2]);
    const strength = Math.hypot(a, b) / Math.max(L, 0.08);
    let h = (Math.atan2(b, a) * 180) / Math.PI;
    if (h < 0) h += 360;
    hue[i] = h;
    const skinLike = h > 22 && h < 78;
    const nearSkin = h >= 78 && h < 84;
    // Near black, tinted light alone gives ink a hue, so dark pixels need a stronger color to count as one.
    const darkness = Math.min(1, Math.max(0, (0.42 - L) / 0.17));
    if (strength > (skinLike ? 0.3 : nearSkin ? 0.17 : 0.125) + 0.2 * darkness) kind[i] = COLORED;
    else if (L < 0.4) kind[i] = DARK;
  }
  return { width, height, kind, hue };
}

/**
 * Second way in, for prints whose colors faded or were replaced: anything that stands out from the brightest
 * surface nearby. It also picks up shadows and background, so it only runs when the first way finds too little.
 */
export function mapContrast(image: Raster): PixelMap {
  const { width, height, data } = image;
  const size = Math.max(6, Math.round(width / 40));
  const across = Math.ceil(width / size);
  const downward = Math.ceil(height / size);
  const bright = new Float32Array(across * downward * 3);
  const histogram = new Uint32Array(256);
  for (let by = 0; by < downward; by++) {
    for (let bx = 0; bx < across; bx++) {
      histogram.fill(0);
      let n = 0;
      const each = (visit: (p: number) => void): void => {
        for (let y = by * size; y < Math.min(height, (by + 1) * size); y++) for (let x = bx * size; x < Math.min(width, (bx + 1) * size); x++) visit((y * width + x) * 4);
      };
      each((p) => {
        histogram[data[p + 1]!]!++;
        n++;
      });
      let cut = 255;
      for (let left = n * 0.2; cut > 0 && left > 0; cut--) left -= histogram[cut]!;
      const sum = [0, 0, 0];
      let used = 0;
      each((p) => {
        if (data[p + 1]! < cut) return;
        for (let c = 0; c < 3; c++) sum[c]! += toLinear(data[p + c]!);
        used++;
      });
      for (let c = 0; c < 3; c++) bright[(by * across + bx) * 3 + c] = sum[c]! / Math.max(1, used);
    }
  }
  // A patch can fill a whole block, so each block borrows the brightest neighbor.
  const white = new Float32Array(bright.length);
  for (let by = 0; by < downward; by++) {
    for (let bx = 0; bx < across; bx++) {
      let best = -1;
      let from = 0;
      for (let y = Math.max(0, by - 1); y <= Math.min(downward - 1, by + 1); y++) {
        for (let x = Math.max(0, bx - 1); x <= Math.min(across - 1, bx + 1); x++) {
          const k = (y * across + x) * 3;
          if (bright[k + 1]! > best) {
            best = bright[k + 1]!;
            from = k;
          }
        }
      }
      for (let c = 0; c < 3; c++) white[(by * across + bx) * 3 + c] = Math.max(0.01, bright[from + c]!);
    }
  }
  const kind = new Uint8Array(width * height);
  const hue = new Float32Array(width * height);
  const lab = new Float32Array(width * height * 3);
  for (let y = 0, i = 0; y < height; y++) {
    const fy = Math.min(downward - 1, Math.max(0, (y + 0.5) / size - 0.5));
    const y0 = Math.floor(fy);
    const y1 = Math.min(downward - 1, y0 + 1);
    for (let x = 0; x < width; x++, i++) {
      const fx = Math.min(across - 1, Math.max(0, (x + 0.5) / size - 0.5));
      const x0 = Math.floor(fx);
      const x1 = Math.min(across - 1, x0 + 1);
      const light = (c: number): number => {
        const top = white[(y0 * across + x0) * 3 + c]! * (1 - fx + x0) + white[(y0 * across + x1) * 3 + c]! * (fx - x0);
        const bottom = white[(y1 * across + x0) * 3 + c]! * (1 - fx + x0) + white[(y1 * across + x1) * 3 + c]! * (fx - x0);
        return top * (1 - fy + y0) + bottom * (fy - y0);
      };
      const p = i * 4;
      const { L, a, b } = linearToOklab(toLinear(data[p]!) / light(0), toLinear(data[p + 1]!) / light(1), toLinear(data[p + 2]!) / light(2));
      lab[i * 3] = L;
      lab[i * 3 + 1] = a;
      lab[i * 3 + 2] = b;
      if (Math.hypot(1 - L, a, b) > 0.15) kind[i] = L < 0.4 && Math.hypot(a, b) < 0.08 ? DARK : COLORED;
    }
  }
  return { width, height, kind, hue, lab };
}

export function findBlobs(image: Raster, map: PixelMap): Blob[] {
  const { width, height, kind, hue, lab } = map;
  const seen = new Uint8Array(kind.length);
  const stack = new Int32Array(kind.length);
  const minArea = Math.max(24, (width * height) / 40000);
  const maxArea = (width * height) / 60;
  const blobs: Blob[] = [];
  for (let start = 0; start < kind.length; start++) {
    const k = kind[start]!;
    if (k === NOT_INK || seen[start]) continue;
    let top = 0;
    stack[top++] = start;
    seen[start] = 1;
    const pixels: number[] = [];
    let area = 0;
    while (top > 0) {
      const i = stack[--top]!;
      area++;
      if (area <= maxArea) pixels.push(i);
      const x = i % width;
      const here = hue[i]!;
      const visit = (j: number): void => {
        if (seen[j] || kind[j] !== k) return;
        if (lab) {
          if (Math.hypot(lab[i * 3]! - lab[j * 3]!, lab[i * 3 + 1]! - lab[j * 3 + 1]!, lab[i * 3 + 2]! - lab[j * 3 + 2]!) > 0.09) return;
        } else if (k === COLORED) {
          const d = Math.abs(hue[j]! - here);
          if (Math.min(d, 360 - d) > 14) return;
        }
        seen[j] = 1;
        stack[top++] = j;
      };
      if (x > 0) visit(i - 1);
      if (x < width - 1) visit(i + 1);
      if (i >= width) visit(i - width);
      if (i < kind.length - width) visit(i + width);
    }
    if (area < minArea || area > maxArea) continue;
    blobs.push(describe(image, pixels, k === DARK));
  }
  return blobs;
}

function describe(image: Raster, pixels: readonly number[], dark: boolean): Blob {
  const { width, data } = image;
  // Corners are the farthest points along the two diagonals. Averaging the best few resists stray pixels.
  const score = [(x: number, y: number) => -x - y, (x: number, y: number) => x - y, (x: number, y: number) => x + y, (x: number, y: number) => y - x];
  const keep = Math.max(3, Math.round(Math.sqrt(pixels.length) * 0.2));
  const best = score.map(() => ({ v: new Float64Array(keep).fill(-Infinity), x: new Float64Array(keep), y: new Float64Array(keep) }));
  let r = 0;
  let g = 0;
  let b = 0;
  for (const i of pixels) {
    const x = i % width;
    const y = (i - x) / width;
    r += toLinear(data[i * 4]!);
    g += toLinear(data[i * 4 + 1]!);
    b += toLinear(data[i * 4 + 2]!);
    score.forEach((f, k) => {
      const slot = best[k]!;
      const v = f(x, y);
      if (v <= slot.v[keep - 1]!) return;
      let at = keep - 1;
      while (at > 0 && slot.v[at - 1]! < v) {
        slot.v[at] = slot.v[at - 1]!;
        slot.x[at] = slot.x[at - 1]!;
        slot.y[at] = slot.y[at - 1]!;
        at--;
      }
      slot.v[at] = v;
      slot.x[at] = x;
      slot.y[at] = y;
    });
  }
  const mean = (a: Float64Array): number => a.reduce((s, v) => s + v, 0) / a.length + 0.5;
  const quad = best.map((slot) => ({ x: mean(slot.x), y: mean(slot.y) })) as unknown as Quad;
  const [tl, tr, br, bl] = quad;
  const across = { x: (tr.x - tl.x + br.x - bl.x) / 2, y: (tr.y - tl.y + br.y - bl.y) / 2 };
  const down = { x: (bl.x - tl.x + br.x - tr.x) / 2, y: (bl.y - tl.y + br.y - tr.y) / 2 };
  const quadArea = Math.abs(across.x * down.y - across.y * down.x);
  return {
    dark,
    area: pixels.length,
    center: { x: (tl.x + tr.x + br.x + bl.x) / 4, y: (tl.y + tr.y + br.y + bl.y) / 4 },
    quad,
    across,
    down,
    fill: pixels.length / Math.max(1, quadArea),
    color: [r / pixels.length, g / pixels.length, b / pixels.length],
  };
}

/** Solid, four-sided and roughly mark-shaped. */
export function looksLikeMark(blob: Blob, aspect: number): boolean {
  const w = Math.hypot(blob.across.x, blob.across.y);
  const h = Math.hypot(blob.down.x, blob.down.y);
  const shape = w / Math.max(1, h) / aspect;
  const skew = Math.abs(blob.across.x * blob.down.x + blob.across.y * blob.down.y) / Math.max(1, w * h);
  return blob.fill > 0.58 && blob.fill < 1.45 && shape > 0.4 && shape < 2.2 && skew < 0.62 && w >= 5 && h >= 5;
}
