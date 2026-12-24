/** Reads one printed mark against the bare fabric beside it, so shade and tinted light cancel out. */
import { fromLinear, hexToRgb, linearToOklab, toLinear, toOklch, type Oklab, type Rgb } from "../image/color";
import { median, quantile, type Raster } from "../image/raster";
import type { Point, Quad } from "../domain";
import { FABRIC } from "../shirt/design";

export interface Frame { center: Point; halfAcross: Point; halfDown: Point }

const FABRIC_LINEAR = hexToRgb(FABRIC).map(toLinear) as unknown as Rgb;
export const FABRIC_LAB = linearToOklab(...FABRIC_LINEAR);

export function pixelAt(image: Raster, x: number, y: number): Rgb | null {
  const px = Math.floor(x);
  const py = Math.floor(y);
  if (px < 0 || py < 0 || px >= image.width || py >= image.height) return null;
  const p = (py * image.width + px) * 4;
  return [toLinear(image.data[p]!), toLinear(image.data[p + 1]!), toLinear(image.data[p + 2]!)];
}

export const inFrame = (f: Frame, a: number, b: number): Point => ({
  x: f.center.x + f.halfAcross.x * a + f.halfDown.x * b,
  y: f.center.y + f.halfAcross.y * a + f.halfDown.y * b,
});

export const medianRgb = (colors: readonly Rgb[]): Rgb => [median(colors.map((c) => c[0])), median(colors.map((c) => c[1])), median(colors.map((c) => c[2]))];

export const divide = (c: Rgb, by: Rgb): Rgb => [c[0] / Math.max(by[0], 1e-3), c[1] / Math.max(by[1], 1e-3), c[2] / Math.max(by[2], 1e-3)];

export const frameQuad = (f: Frame): Quad => [inFrame(f, -1, -1), inFrame(f, 1, -1), inFrame(f, 1, 1), inFrame(f, -1, 1)];

/** Points in the bare fabric around a mark. */
export function gutterPoints(frame: Frame, gutter: number): Point[] {
  const edge = 1 + gutter;
  const sides = [-0.5, 0, 0.5].flatMap((t) => [[-edge, t], [edge, t], [t, -edge], [t, edge]] as const);
  const corners = [[-edge, -edge], [edge, -edge], [-edge, edge], [edge, edge]] as const;
  return [...sides, ...corners].map(([a, b]) => inFrame(frame, a, b));
}

/** The same strips, one list per side: left, right, above, below. */
export function gutterSides(frame: Frame, gutter: number): Point[][] {
  const edge = 1 + gutter;
  const along = [-1, -0.5, 0, 0.5, 1];
  return [-edge, edge].map((a) => along.map((b) => inFrame(frame, a, b))).concat([-edge, edge].map((b) => along.map((a) => inFrame(frame, a, b))));
}

/** Light beside a mark, assuming most of its surroundings are fabric. Used once, to get a first idea of the light. */
export function gutterLight(image: Raster, frame: Frame, gutter: number): Rgb | null {
  const colors = gutterPoints(frame, gutter).map((p) => pixelAt(image, p.x, p.y)).filter((c): c is Rgb => c !== null);
  return colors.length < 8 ? null : medianRgb(colors);
}

/** Brightness guess before we know where the shirt is. */
export function roughLight(image: Raster): Rgb {
  const greys: number[] = [];
  const step = Math.max(1, Math.floor(image.width / 90));
  for (let y = 0; y < image.height; y += step) {
    for (let x = 0; x < image.width; x += step) greys.push(Math.max(...pixelAt(image, x, y)!));
  }
  const v = Math.max(0.05, quantile(greys, 0.92));
  return [v, v, v];
}

/** Two bands between the numeral and the edge. A soft edge reaches about 0.2 inward, a numeral ends at 0.4. */
const RING: readonly (readonly [number, number])[] = [-0.68, -0.54, 0.54, 0.68].flatMap((b) => [-0.65, -0.4, -0.13, 0.13, 0.4, 0.65].map((a) => [a, b] as const));

export interface InkReading {
  /** Ink color as it would look on the design, light removed. Null when the fabric beside it cannot be read. */
  lab: Oklab | null;
  white: Rgb | null;
  /** True when the fabric beside the mark is burnt out, which makes colors unreliable. */
  clipped: boolean;
}

export function readInk(image: Raster, frame: Frame, gutter: number, light: Rgb): InkReading {
  const ink = RING.map(([a, b]) => inFrame(frame, a, b)).map((p) => pixelAt(image, p.x, p.y)).filter((c): c is Rgb => c !== null);
  const fabric = gutterPoints(frame, gutter)
    .map((p) => pixelAt(image, p.x, p.y))
    .filter((c): c is Rgb => c !== null && isFabric(divide(c, light), 0.09));
  if (ink.length < 12 || fabric.length < 6) return { lab: null, white: null, clipped: false };
  const white = medianRgb(fabric);
  const [r, g, b] = divide(medianRgb(ink), white);
  return {
    lab: linearToOklab(r * FABRIC_LINEAR[0], g * FABRIC_LINEAR[1], b * FABRIC_LINEAR[2]),
    white,
    clipped: white.filter((v) => fromLinear(v) >= 253.5).length >= 2,
  };
}

/** Bright and close to neutral once the light is removed. */
export function isFabric([r, g, b]: Rgb, tint = 0.075): boolean {
  const lab = linearToOklab(r, g, b);
  return lab.L > 0.66 && Math.hypot(lab.a, lab.b) / lab.L < tint;
}

/** Warm tint from which a bright patch is skin, not fabric. White fabric in real try-ons stayed under 0.015, very pale skin starts near 0.028. */
const SKIN_TINT = 0.025;

/** Pale skin is as bright as white fabric. Its middle color over a patch still gives it away, where single points are too noisy. */
export function looksLikeSkin(patch: readonly Rgb[], light: Rgb): boolean {
  if (patch.length === 0) return false;
  const { L, C, h } = toOklch(linearToOklab(...divide(medianRgb(patch), light)));
  return h > 20 && h < 82 && C / Math.max(L, 0.08) > SKIN_TINT;
}

export type Material = "fabric" | "ink" | "color" | "skin" | "other" | "outside";

/** What a point shows, once the light is removed. */
export function classify(color: Rgb | null, light: Rgb): Material {
  if (!color) return "outside";
  const lab = linearToOklab(...divide(color, light));
  const { C, h, L } = toOklch(lab);
  const strength = C / Math.max(L, 0.08);
  if (L > 0.66 && strength < 0.075) return "fabric";
  if (L < 0.43 && strength < 0.2) return "ink";
  if (h > 20 && h < 82 && strength > 0.05 && strength < 0.36) return "skin";
  if (strength > 0.125) return "color";
  return "other";
}


