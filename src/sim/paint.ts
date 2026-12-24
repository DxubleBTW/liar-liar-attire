/** Small shaded-drawing kit for the mannequins: tapered limbs, a torso, soft edges. */
import { hexToRgb, type Rgb } from "@/core/image/color";
import { clamp, type Raster } from "@/core/image/raster";

export interface Vec { x: number; y: number }

export function blend(out: Raster, x: number, y: number, r: number, g: number, b: number, a: number): void {
  if (x < 0 || y < 0 || x >= out.width || y >= out.height || a <= 0) return;
  const p = (y * out.width + x) * 4;
  const d = out.data;
  const k = a > 1 ? 1 : a;
  d[p] = d[p]! + (r - d[p]!) * k;
  d[p + 1] = d[p + 1]! + (g - d[p + 1]!) * k;
  d[p + 2] = d[p + 2]! + (b - d[p + 2]!) * k;
  d[p + 3] = 255;
}

/** Brightness of a rounded surface. side is -1 at the left edge and 1 at the right edge. */
export function roundShade(side: number): number {
  const s = clamp(side, -1, 1);
  const facing = Math.sqrt(1 - s * s);
  return 0.57 + 0.38 * Math.max(0, facing * 0.86 - s * 0.5) + 0.03 * facing;
}

/** Where a point sits on a limb: t runs 0 to 1 along it, side -1 to 1 across it. */
export function onLimb(px: number, py: number, a: Vec, b: Vec, ra: number, rb: number): { t: number; side: number; inside: number } {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const len2 = dx * dx + dy * dy;
  const raw = ((px - a.x) * dx + (py - a.y) * dy) / len2;
  const t = clamp(raw, 0, 1);
  const r = ra + (rb - ra) * t;
  const cx = a.x + dx * t;
  const cy = a.y + dy * t;
  const dist = Math.hypot(px - cx, py - cy);
  const cross = ((px - a.x) * -dy + (py - a.y) * dx) / Math.sqrt(len2);
  return { t: raw, side: cross / r, inside: r - dist };
}

export function drawLimb(out: Raster, a: Vec, b: Vec, ra: number, rb: number, color: string | Rgb, light = 1): void {
  const [r, g, bl] = typeof color === "string" ? hexToRgb(color) : color;
  const pad = Math.max(ra, rb) + 2;
  const x0 = Math.floor(Math.min(a.x, b.x) - pad);
  const x1 = Math.ceil(Math.max(a.x, b.x) + pad);
  const y0 = Math.floor(Math.min(a.y, b.y) - pad);
  const y1 = Math.ceil(Math.max(a.y, b.y) + pad);
  for (let y = y0; y <= y1; y++) {
    for (let x = x0; x <= x1; x++) {
      const { side, inside } = onLimb(x + 0.5, y + 0.5, a, b, ra, rb);
      if (inside <= -0.5) continue;
      const s = roundShade(b.y >= a.y ? -side : side) * light;
      blend(out, x, y, r * s, g * s, bl * s, inside + 0.5);
    }
  }
}

export function drawEllipse(out: Raster, c: Vec, rx: number, ry: number, color: string, light = 1): void {
  const [r, g, b] = hexToRgb(color);
  for (let y = Math.floor(c.y - ry - 1); y <= c.y + ry + 1; y++) {
    for (let x = Math.floor(c.x - rx - 1); x <= c.x + rx + 1; x++) {
      const nx = (x + 0.5 - c.x) / rx;
      const ny = (y + 0.5 - c.y) / ry;
      const d = Math.hypot(nx, ny);
      const inside = (1 - d) * Math.min(rx, ry);
      if (inside <= -0.5) continue;
      const s = roundShade(nx * 0.92) * (1 - 0.12 * ny) * light;
      blend(out, x, y, r * s, g * s, b * s, inside + 0.5);
    }
  }
}

/** Smooth curve through (position, value) stops. */
export function profile(stops: readonly (readonly [number, number])[]): (at: number) => number {
  return (at) => {
    const first = stops[0]!;
    if (at <= first[0]) return first[1];
    for (let i = 1; i < stops.length; i++) {
      const [p1, v1] = stops[i]!;
      const [p0, v0] = stops[i - 1]!;
      if (at <= p1) {
        const t = (at - p0) / (p1 - p0);
        return v0 + (v1 - v0) * t * t * (3 - 2 * t);
      }
    }
    return stops.at(-1)![1];
  };
}

/** Repeated separable box blur, close to a Gaussian. Works on color only. */
export function blur(img: Raster, radius: number): void {
  if (radius <= 0.05) return;
  const sigma = radius;
  const size = Math.max(1, Math.ceil(sigma * 3));
  const kernel = Array.from({ length: size * 2 + 1 }, (_, i) => Math.exp(-((i - size) ** 2) / (2 * sigma * sigma)));
  const sum = kernel.reduce((a, b) => a + b, 0);
  const pass = (horizontal: boolean): void => {
    const src = img.data.slice();
    const { width: w, height: h } = img;
    for (let y = 0; y < h; y++) {
      for (let x = 0; x < w; x++) {
        let r = 0;
        let g = 0;
        let b = 0;
        for (let k = -size; k <= size; k++) {
          const sx = horizontal ? clamp(x + k, 0, w - 1) : x;
          const sy = horizontal ? y : clamp(y + k, 0, h - 1);
          const p = (sy * w + sx) * 4;
          const weight = kernel[k + size]! / sum;
          r += src[p]! * weight;
          g += src[p + 1]! * weight;
          b += src[p + 2]! * weight;
        }
        const q = (y * w + x) * 4;
        img.data[q] = r;
        img.data[q + 1] = g;
        img.data[q + 2] = b;
      }
    }
  };
  pass(true);
  pass(false);
}
