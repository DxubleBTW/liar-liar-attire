/**
 * Drawing kit for the Halfmoon Supply sample garments. Everything is plain polygons in the test-shirt canvas units.
 * Every printed piece is clipped to the garment edge before it becomes a shape, so nothing pokes outside the tee outline.
 */
import { fromLinear, hexToRgb, toLinear } from "@/core/image/color";
import { seededRandom } from "@/core/image/raster";
import { BODY, CANVAS, type Rect } from "@/core/shirt/design";
import { NECK, OUTLINE, SLEEVE, type Shape, type ShapeRole } from "@/core/shirt/shapes";

export type P = readonly [number, number];

// ------------------------------------------------------------------ geometry
export const rectPoints = ({ x, y, w, h }: Rect): P[] => [[x, y], [x + w, y], [x + w, y + h], [x, y + h]];
export const mirror = ([x, y]: P): P => [CANVAS.width - x, y];
const lerp = (a: P, b: P, t: number): P => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t];

/** Quadratic curve from a to b with both ends included (steps + 1 points). Same formula as the tee outline. */
export function curve(a: P, control: P, b: P, steps: number): P[] {
  return Array.from({ length: steps + 1 }, (_, i): P => {
    const t = i / steps;
    const u = 1 - t;
    return [u * u * a[0] + 2 * u * t * control[0] + t * t * b[0], u * u * a[1] + 2 * u * t * control[1] + t * t * b[1]];
  });
}

export function regularPolygon(center: P, radius: number, sides = 16): P[] {
  return Array.from({ length: sides }, (_, i): P => {
    const a = (i / sides) * 2 * Math.PI;
    return [center[0] + radius * Math.cos(a), center[1] + radius * Math.sin(a)];
  });
}

export function signedArea(points: readonly P[]): number {
  let sum = 0;
  points.forEach((a, i) => {
    const b = points[(i + 1) % points.length]!;
    sum += a[0] * b[1] - b[0] * a[1];
  });
  return sum / 2;
}

/**
 * The part of `subject` inside the convex polygon `window` (Sutherland-Hodgman), exact up to rounding.
 * The subject may be concave, like the tee outline. When the result falls into several pieces (a band crossing
 * both sleeves and the body), the pieces are joined by zero-width edges along the window's sides. Those enclose
 * no area, so the raster and the SVG both fill them as nothing.
 */
export function clipToConvex(subject: readonly P[], window: readonly P[]): P[] {
  const turn = signedArea(window) >= 0 ? 1 : -1;
  let out: P[] = [...subject];
  for (let i = 0; i < window.length && out.length > 0; i++) {
    const a = window[i]!;
    const b = window[(i + 1) % window.length]!;
    const side = (q: P): number => turn * ((b[0] - a[0]) * (q[1] - a[1]) - (b[1] - a[1]) * (q[0] - a[0]));
    const input = out;
    out = [];
    input.forEach((p, j) => {
      const q = input[(j + 1) % input.length]!;
      const sp = side(p);
      const sq = side(q);
      if (sp >= 0) out.push(p);
      if (sp >= 0 !== sq >= 0) out.push(lerp(p, q, sp / (sp - sq)));
    });
  }
  return out;
}

/** The garment edge: the tee outline, cut straight across at hemY when the garment is cropped. */
export function silhouette(hemY: number): P[] {
  return hemY >= BODY.hemY ? [...OUTLINE] : clipToConvex(OUTLINE, rectPoints({ x: 0, y: 0, w: CANVAS.width, h: hemY }));
}

/** Convex quads that draw a line of the given width along a polyline. */
export function ribbon(line: readonly P[], width: number): P[][] {
  const half = width / 2;
  const sides = line.map((p, i): readonly [P, P] => {
    const a = line[Math.max(0, i - 1)]!;
    const b = line[Math.min(line.length - 1, i + 1)]!;
    const length = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1;
    const nx = (-(b[1] - a[1]) / length) * half;
    const ny = ((b[0] - a[0]) / length) * half;
    return [[p[0] + nx, p[1] + ny], [p[0] - nx, p[1] - ny]];
  });
  return sides.slice(1).map(([left, right], i) => [sides[i]![0], left, right, sides[i]![1]]);
}

/** The same color with its light scaled by k in linear RGB, so the hue stays put. */
export function darker(hex: string, k: number): string {
  return `#${hexToRgb(hex).map((c) => Math.round(fromLinear(toLinear(c) * k)).toString(16).padStart(2, "0")).join("")}`;
}

function bounds(points: readonly P[]): { x0: number; y0: number; x1: number; y1: number } {
  let x0 = Infinity;
  let y0 = Infinity;
  let x1 = -Infinity;
  let y1 = -Infinity;
  for (const [x, y] of points) {
    x0 = Math.min(x0, x);
    y0 = Math.min(y0, y);
    x1 = Math.max(x1, x);
    y1 = Math.max(y1, y);
  }
  return { x0, y0, x1, y1 };
}

// ------------------------------------------------------------------ painter
export interface Painter {
  readonly shapes: Shape[];
  /** Fills the whole garment. */
  fillAll(fill: string): void;
  /** Fills the part of a convex piece that lies on the garment. Pieces off the garment are dropped. */
  paint(piece: readonly P[], fill: string, role?: ShapeRole): void;
}

export function garmentPainter(edge: readonly P[]): Painter {
  const box = bounds(edge);
  const shapes: Shape[] = [];
  return {
    shapes,
    fillAll: (fill) => {
      shapes.push({ kind: "path", points: edge, fill, role: "fabric" });
    },
    paint: (piece, fill, role = "fabric") => {
      const b = bounds(piece);
      if (b.x1 <= box.x0 || b.x0 >= box.x1 || b.y1 <= box.y0 || b.y0 >= box.y1) return;
      const points = clipToConvex(edge, piece);
      if (points.length < 3 || Math.abs(signedArea(points)) < 0.25) return;
      shapes.push({ kind: "path", points, fill, role });
    },
  };
}

// ------------------------------------------------------------------ trims
/** Rib collar, armhole seams, cuff hems and a soft body hem line, so every garment reads as clothing. */
export function drawTrims(p: Painter, { seam, hem, hemY }: { seam: string; hem: string; hemY: number }): void {
  // The collar is everything on the garment above a curve that runs 26 units outside the neckline.
  // That region is convex, so one clip gives one clean band that tapers into the shoulders.
  const collarEdge = curve([NECK.left - 26, NECK.y + 4], [BODY.center, NECK.depth * 1.5 + 50], [NECK.right + 26, NECK.y + 4], 24);
  p.paint([...collarEdge, [NECK.right + 26, 0], [NECK.left - 26, 0]], seam, "seam");

  const armhole = curve(SLEEVE.shoulder, [978, 270], SLEEVE.armpit, 14);
  const cuff = [lerp(SLEEVE.cuffTop, SLEEVE.shoulder, 0.06), lerp(SLEEVE.cuffBottom, SLEEVE.armpit, 0.22)];
  for (const side of [(q: P): P => q, mirror]) {
    for (const quad of ribbon(armhole.map(side), 6)) p.paint(quad, seam, "seam");
    for (const quad of ribbon(cuff.map(side), 5)) p.paint(quad, hem, "seam");
  }
  p.paint(rectPoints({ x: 0, y: hemY - 26, w: CANVAS.width, h: 5 }), hem, "seam");
}

// ------------------------------------------------------------------ prints
const YOKE_BOTTOM = 296;

/** Even horizontal stripes over body and sleeves, below a plain shoulder yoke. */
export function drawStripes(p: Painter, { color, count, hemY, seam }: { color: string; count: number; hemY: number; seam: string }): void {
  const top = YOKE_BOTTOM + 26;
  const pitch = (hemY - 60 - top) / count;
  for (let i = 0; i < count; i++) p.paint(rectPoints({ x: 0, y: top + i * pitch, w: CANVAS.width, h: pitch * 0.46 }), color);
  p.paint(rectPoints({ x: 325, y: YOKE_BOTTOM - 4, w: CANVAS.width - 650, h: 4 }), seam, "seam");
}

const MOON_RADIUS = 78;
const EMBLEM_WIDTH = 230;
const BARS: readonly number[] = [EMBLEM_WIDTH, 164, 98];
const BAR = { height: 20, gap: 14, below: 18 };
const EMBLEM_TOP = 356;

/** Box around the chest emblem: a half moon above three shortening bars. */
export const HALFMOON_EMBLEM: Rect = {
  x: BODY.center - EMBLEM_WIDTH / 2,
  y: EMBLEM_TOP,
  w: EMBLEM_WIDTH,
  h: 2 * MOON_RADIUS + BAR.below + BARS.length * BAR.height + (BARS.length - 1) * BAR.gap,
};

export function drawEmblem(p: Painter, color: string): void {
  const flat = BODY.center - MOON_RADIUS / 2;
  const cy = EMBLEM_TOP + MOON_RADIUS;
  const moon = Array.from({ length: 25 }, (_, i): P => {
    const a = -Math.PI / 2 + (i / 24) * Math.PI;
    return [flat + MOON_RADIUS * Math.cos(a), cy + MOON_RADIUS * Math.sin(a)];
  });
  p.paint(moon, color);
  BARS.forEach((w, i) => {
    const y = EMBLEM_TOP + 2 * MOON_RADIUS + BAR.below + i * (BAR.height + BAR.gap);
    p.paint(rectPoints({ x: BODY.center - w / 2, y, w, h: BAR.height }), color);
  });
}

/** Two-tone check: light bands both ways, dark where they cross. Then a placket line with five buttons. */
export function drawCheck(p: Painter, { light, dark, placket, button }: { light: string; dark: string; placket: string; button: string }): void {
  const pitch = 72;
  const band = 36;
  const xs: number[] = [];
  const ys: number[] = [];
  for (let x = BODY.center - band / 2 - pitch * 10; x < CANVAS.width; x += pitch) xs.push(x);
  for (let y = -band / 2; y < CANVAS.height; y += pitch) ys.push(y);
  for (const x of xs) p.paint(rectPoints({ x, y: 0, w: band, h: CANVAS.height }), light);
  for (const y of ys) p.paint(rectPoints({ x: 0, y, w: CANVAS.width, h: band }), light);
  for (const x of xs) for (const y of ys) p.paint(rectPoints({ x, y, w: band, h: band }), dark);

  p.paint(rectPoints({ x: BODY.center + 15, y: NECK.y, w: 6, h: 650 - NECK.y }), placket, "seam");
  for (let i = 0; i < 5; i++) p.paint(regularPolygon([BODY.center, 268 + i * 88], 10), button, "seam");
}

/** Fern sprigs in a half-drop repeat: every other column sits half a step lower. */
export function drawFerns(p: Painter, { colors, seed }: { colors: readonly [string, string]; seed: number }): void {
  const random = seededRandom(seed);
  const pitchX = 132;
  const pitchY = 156;
  for (let col = 0; col <= 10; col++) {
    for (let row = -1; row <= 9; row++) {
      const base: P = [BODY.center + (col - 5) * pitchX, 60 + row * pitchY + (col % 2) * (pitchY / 2)];
      const size = 1 + (random() - 0.5) * 0.24;
      const leaves = 5 + Math.floor(random() * 3);
      sprig(p, base, size, leaves, colors[(col + row + 2) % 2]!);
    }
  }
}

function sprig(p: Painter, base: P, size: number, leaves: number, color: string): void {
  const lean = (-72 * Math.PI) / 180;
  const length = 92 * size;
  const dir: P = [Math.cos(lean), Math.sin(lean)];
  const tip: P = [base[0] + dir[0] * length, base[1] + dir[1] * length];
  const bend: P = [(base[0] + tip[0]) / 2 - dir[1] * 9 * size, (base[1] + tip[1]) / 2 + dir[0] * 9 * size];
  for (const quad of ribbon(curve(base, bend, tip, 6), 4 * size)) p.paint(quad, color);
  for (let i = 0; i < leaves; i++) {
    const last = i === leaves - 1;
    const t = last ? 1 : 0.22 + (0.66 * i) / (leaves - 2);
    const u = 1 - t;
    const at: P = [u * u * base[0] + 2 * u * t * bend[0] + t * t * tip[0], u * u * base[1] + 2 * u * t * bend[1] + t * t * tip[1]];
    const along = Math.atan2(u * (bend[1] - base[1]) + t * (tip[1] - bend[1]), u * (bend[0] - base[0]) + t * (tip[0] - bend[0]));
    const angle = last ? along : along + (i % 2 === 0 ? -0.92 : 0.92);
    p.paint(leaf(at, angle, 30 * size * (1 - 0.35 * t), 11 * size * (1 - 0.25 * t)), color);
  }
}

/** A pointed oval from `at` toward `angle`. Convex. */
function leaf(at: P, angle: number, length: number, width: number): P[] {
  const ux = Math.cos(angle);
  const uy = Math.sin(angle);
  const k = 6;
  const point = (s: number, side: number): P => {
    const w = side * (width / 2) * Math.sin(Math.PI * s);
    return [at[0] + ux * length * s - uy * w, at[1] + uy * length * s + ux * w];
  };
  const one = Array.from({ length: k + 1 }, (_, i) => point(i / k, 1));
  const other = Array.from({ length: k - 1 }, (_, i) => point((k - 1 - i) / k, -1));
  return [...one, ...other];
}

/** Top and bottom halves in two colors with a narrow line where they meet. */
export function drawBlocks(p: Painter, { bottom, line, splitY, hemY }: { bottom: string; line: string; splitY: number; hemY: number }): void {
  p.paint(rectPoints({ x: 0, y: splitY, w: CANVAS.width, h: hemY - splitY }), bottom);
  p.paint(rectPoints({ x: 0, y: splitY - 5, w: CANVAS.width, h: 10 }), line, "band");
}
