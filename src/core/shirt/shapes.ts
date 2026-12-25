/**
 * Turns a design into plain rectangles and polygons, then into SVG (screens) or pixels (try-on input).
 * Both outputs come from the same list, so what people see is what gets measured.
 */
import { hexToRgb } from "../image/color";
import { createRaster, type Raster } from "../image/raster";
import { BODY, CANVAS, CORNER, FABRIC, HEM_BAND, PALETTE, type InkColor, type Rect, type ShirtDesign } from "./design";
import { placeBlockDigits, placeDigits } from "./digits";

export type Shape =
  | { kind: "rect"; rect: Rect; round?: number; fill: string; markId?: string; role: ShapeRole }
  | { kind: "path"; points: readonly P[]; holes?: readonly (readonly P[])[]; fill: string; markId?: string; role: ShapeRole };
export type ShapeRole = "fabric" | "seam" | "collar" | "mark" | "numeral" | "band";
type P = readonly [number, number];

/** What to print in one square. Lets the simulator print a wrong shirt from the same code. */
export interface PrintedMark { id: string; number: number; color: InkColor | null; fill?: string; rect: Rect }

const SEAM = "#e2dfd6";

export const printedMarks = (design: ShirtDesign): PrintedMark[] =>
  design.marks.map(({ id, number, color, rect }) => ({ id, number, color, rect }));

export function shirtShapes(design: ShirtDesign, marks: readonly PrintedMark[] = printedMarks(design)): Shape[] {
  const shapes: Shape[] = [
    { kind: "path", points: OUTLINE, fill: FABRIC, role: "fabric" },
    ...SEAMS.map((points): Shape => ({ kind: "path", points, fill: SEAM, role: "seam" })),
  ];
  if (design.id === "plain") return shapes;

  shapes.push({ kind: "rect", rect: { x: BODY.left, y: HEM_BAND.top, w: BODY.right - BODY.left, h: HEM_BAND.bottom - HEM_BAND.top }, fill: PALETTE.ink, role: "band" });
  shapes.push(...sleeveBands());

  const old = design.version === "1";
  for (const mark of marks) {
    if (!mark.color) continue;
    shapes.push({ kind: "rect", rect: mark.rect, ...(old || design.cols === 1 ? {} : { round: (CORNER * mark.rect.h) / 100 }), fill: mark.fill ?? PALETTE[mark.color], markId: mark.id, role: "mark" });
    if (design.cols === 1) continue;
    const fill = mark.color === "yellow" ? PALETTE.ink : FABRIC;
    for (const { contours } of (old ? placeBlockDigits : placeDigits)(mark.number, mark.rect)) {
      if (old) shapes.push(...contours.map((points): Shape => ({ kind: "path", points, fill, markId: mark.id, role: "numeral" })));
      else shapes.push({ kind: "path", points: contours[0]!, holes: contours.slice(1), fill, markId: mark.id, role: "numeral" });
    }
  }
  return shapes;
}

// ------------------------------------------------------------------ outline
const curve = (a: P, control: P, b: P, steps = 14): P[] =>
  Array.from({ length: steps }, (_, i) => {
    const t = (i + 1) / steps;
    const u = 1 - t;
    return [u * u * a[0] + 2 * u * t * control[0] + t * t * b[0], u * u * a[1] + 2 * u * t * control[1] + t * t * b[1]] as const;
  });
const mirror = ([x, y]: P): P => [CANVAS.width - x, y];

/** Sleeve corners on the right side: shoulder top, cuff top, cuff bottom, armpit. */
export const SLEEVE = { shoulder: [872, 122], cuffTop: [1226, 392], cuffBottom: [1108, 536], armpit: [1040, 440] } as const satisfies Record<string, P>;
export const NECK = { left: 526, right: 774, y: 92, depth: 196 } as const;

const RIGHT_SIDE: P[] = [
  [NECK.right, NECK.y],
  ...curve([NECK.right, NECK.y], [822, 102], SLEEVE.shoulder, 6),
  ...curve(SLEEVE.shoulder, [990, 160], SLEEVE.cuffTop, 14),
  SLEEVE.cuffBottom,
  ...curve(SLEEVE.cuffBottom, [1062, 490], SLEEVE.armpit, 6),
  ...curve(SLEEVE.armpit, [1034, 850], [BODY.right, BODY.hemY], 10),
];
const NECKLINE = curve([NECK.left, NECK.y], [BODY.center, NECK.depth * 1.5], [NECK.right, NECK.y], 24);
export const OUTLINE: P[] = [...RIGHT_SIDE, ...[...RIGHT_SIDE].reverse().map(mirror), ...NECKLINE];

const collarOuter = curve([NECK.left - 22, NECK.y + 4], [BODY.center, NECK.depth * 1.5 + 44], [NECK.right + 22, NECK.y + 4], 24);
const SEAMS: P[][] = [
  [[NECK.left - 22, NECK.y + 4], ...collarOuter, [NECK.right + 16, NECK.y + 2], ...[...curve([NECK.left - 16, NECK.y + 2], [BODY.center, NECK.depth * 1.5 + 36], [NECK.right + 16, NECK.y + 2], 24)].reverse()],
  seamLine(SLEEVE.shoulder, [978, 270], SLEEVE.armpit),
  seamLine(SLEEVE.shoulder, [978, 270], SLEEVE.armpit).map(mirror),
];

function seamLine(a: P, control: P, b: P): P[] {
  const line = [a, ...curve(a, control, b, 14)];
  return [...line, ...[...line].reverse().map(([x, y]): P => [x + 5, y])];
}

function sleeveBands(): Shape[] {
  const { shoulder, cuffTop, cuffBottom, armpit } = SLEEVE;
  const lerp = (a: P, b: P, t: number): P => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t];
  const band = [lerp(cuffTop, shoulder, 0.055), lerp(cuffTop, shoulder, 0.125), lerp(cuffBottom, armpit, 0.4), lerp(cuffBottom, armpit, 0.18)];
  const points: P[] = [[band[0]![0] - 3, band[0]![1] + 8], [band[1]![0] - 3, band[1]![1] + 10], band[2]!, band[3]!];
  return [points, points.map(mirror)].map((p): Shape => ({ kind: "path", points: p, fill: PALETTE.ink, role: "band" }));
}

// ------------------------------------------------------------------ outputs
/** One outline and its holes, as an SVG path. Draw it with fill-rule evenodd. */
export const pathData = (points: readonly P[], holes: readonly (readonly P[])[] = [], digits = 1): string => {
  const n = (v: number): string => String(Math.round(v * 10 ** digits) / 10 ** digits);
  return [points, ...holes].map((c) => `M${c.map(([x, y]) => `${n(x)} ${n(y)}`).join("L")}Z`).join("");
};

export function shapesToSvg(shapes: readonly Shape[], options: { background?: string; title: string }): string {
  const n = (v: number): string => String(Math.round(v * 10) / 10);
  const body = shapes
    .map((s) =>
      s.kind === "rect"
        ? `<rect x="${n(s.rect.x)}" y="${n(s.rect.y)}" width="${n(s.rect.w)}" height="${n(s.rect.h)}"${s.round ? ` rx="${n(s.round)}"` : ""} fill="${s.fill}"/>`
        : `<path d="${pathData(s.points, s.holes)}" fill-rule="evenodd" fill="${s.fill}"/>`,
    )
    .join("");
  const back = options.background ? `<rect width="100%" height="100%" fill="${options.background}"/>` : "";
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${CANVAS.width} ${CANVAS.height}" role="img" aria-label="${options.title}">${back}${body}</svg>`;
}

/** What is really printed or dyed. Drawn seams are left out, because a photo of cloth brings its own. */
export const withoutSeams = (shapes: readonly Shape[]): Shape[] => shapes.filter((s) => s.role !== "seam");

/** Draws shapes with 4 x 4 samples per pixel. Pixels outside every shape stay transparent. */
export function shapesToRaster(shapes: readonly Shape[], scale: number): Raster {
  const out = createRaster(Math.round(CANVAS.width * scale), Math.round(CANVAS.height * scale));
  for (const shape of shapes) {
    const contours = shape.kind === "path" ? [shape.points, ...(shape.holes ?? [])] : [rectPoints(shape.rect, shape.round)];
    fillContours(out, contours.map((c) => c.map(([x, y]) => [x * scale, y * scale] as const)), hexToRgb(shape.fill));
  }
  return out;
}

/** The corners of a box, or its outline when the corners are round. */
export function rectPoints({ x, y, w, h }: Rect, round = 0): P[] {
  if (round <= 0) return [[x, y], [x + w, y], [x + w, y + h], [x, y + h]];
  const corners = [[x + w - round, y + round, -90], [x + w - round, y + h - round, 0], [x + round, y + h - round, 90], [x + round, y + round, 180]] as const;
  return corners.flatMap(([cx, cy, from]) => [0, 15, 30, 45, 60, 75, 90].map((turn): P => {
    const angle = ((from + turn) * Math.PI) / 180;
    return [cx + round * Math.cos(angle), cy + round * Math.sin(angle)];
  }));
}

export const fillPolygon = (out: Raster, points: readonly P[], rgb: readonly [number, number, number]): void => fillContours(out, [points], rgb);

/** Fills outlines. Where two of them overlap there is a hole. */
export function fillContours(out: Raster, contours: readonly (readonly P[])[], [r, g, b]: readonly [number, number, number]): void {
  const SUB = 4;
  let top = Infinity;
  let bottom = -Infinity;
  for (const points of contours) for (const [, y] of points) {
    top = Math.min(top, y);
    bottom = Math.max(bottom, y);
  }
  const y0 = Math.max(0, Math.floor(top));
  const y1 = Math.min(out.height - 1, Math.ceil(bottom));
  const cover = new Float32Array(out.width + 1);
  for (let y = y0; y <= y1; y++) {
    cover.fill(0);
    for (let sub = 0; sub < SUB; sub++) {
      const sy = y + (sub + 0.5) / SUB;
      const hits: number[] = [];
      for (const points of contours) for (let i = 0; i < points.length; i++) {
        const [ax, ay] = points[i]!;
        const [bx, by] = points[(i + 1) % points.length]!;
        if (ay <= sy !== by <= sy) hits.push(ax + ((sy - ay) / (by - ay)) * (bx - ax));
      }
      hits.sort((p, q) => p - q);
      for (let i = 0; i + 1 < hits.length; i += 2) {
        const from = Math.max(0, hits[i]!);
        const to = Math.min(out.width, hits[i + 1]!);
        for (let x = Math.floor(from); x < to; x++) cover[x]! += (Math.min(to, x + 1) - Math.max(from, x)) / SUB;
      }
    }
    for (let x = 0; x < out.width; x++) {
      const a = Math.min(1, cover[x]!);
      if (a <= 0) continue;
      const p = (y * out.width + x) * 4;
      const oldA = out.data[p + 3]! / 255;
      const newA = a + oldA * (1 - a);
      const mix = (next: number, old: number): number => (next * a + old * oldA * (1 - a)) / newA;
      out.data[p] = mix(r, out.data[p]!);
      out.data[p + 1] = mix(g, out.data[p + 1]!);
      out.data[p + 2] = mix(b, out.data[p + 2]!);
      out.data[p + 3] = newA * 255;
    }
  }
}
