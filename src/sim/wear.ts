/**
 * Prints a flat garment onto a photo of a blank T-shirt, with the photo's own folds and light, with or without fibs.
 * Pictures from here are always labeled "Simulated".
 */
import { fromLinear, toLinear } from "@/core/image/color";
import { clamp, createRaster, seededRandom, type Raster } from "@/core/image/raster";
import { BODY, CANVAS, HEM_BAND, type InkColor, type ShirtDesign } from "@/core/shirt/design";
import { SLEEVE } from "@/core/shirt/shapes";
import { blur } from "./blur";
import { CALM, type Harmless, type Lie } from "./changes";
import { dressDesign, eraseLogo, onCloth, recolor, sampleGarment, type FlatGarment } from "./garments";
import type { Plate } from "./plate";

export interface Point { x: number; y: number }
export interface TrueMark {
  id: string;
  /** Color really printed there, or null when the fib removed the mark. */
  shown: InkColor | null;
  /** Id of the design mark whose look is printed there. */
  looksLike: string | null;
  /** Center in the picture. Null when that part of the shirt is not in view. */
  at: Point | null;
}
export interface SimulatedTryOn { image: Raster; marks: TrueMark[] }
export interface WearOptions {
  lies?: readonly Lie[];
  harmless?: Harmless;
  seed?: number;
  /** Pixels per print unit of the flat drawing. More than the usual 0.5 only helps on a big photo. */
  detail?: number;
}
/** The photo with the shirt taken away. Without one, everything around the garment stays see-through. */
export interface Scene { plate: Plate; behind: Raster | null }

const LINEAR = Float64Array.from({ length: 256 }, (_, v) => toLinear(v));
interface Place { id: string; shown: InkColor | null; looksLike: string | null; gx: number; gy: number }

export function wearShirt(scene: Scene, design: ShirtDesign, options: WearOptions = {}): SimulatedTryOn {
  const lies = options.lies ?? [];
  const { garment, printed } = dressDesign(design, lies, { seams: false, ...(options.detail ? { scale: options.detail } : {}) });
  const places = design.marks.map((mark): Place => {
    const print = printed.find((p) => Math.abs(p.rect.x - mark.rect.x) < 1 && Math.abs(p.rect.y - mark.rect.y) < 1);
    return { id: mark.id, shown: print?.color ?? null, looksLike: print?.color ? print.id : null, gx: mark.rect.x + mark.rect.w / 2, gy: mark.rect.y + mark.rect.h / 2 };
  });
  return dress(scene, garment, places, design.pitchY || 100, options);
}

export function wearGarment(scene: Scene, garment: FlatGarment, options: WearOptions = {}): SimulatedTryOn {
  const lies = options.lies ?? [];
  return dress(scene, recolor(eraseLogo(garment, lies), lies), [], 100, options, cutSleeve);
}

/** A sleeve is cut from the same cloth as the body, with the print running around the arm: rows lie along the cuff. */
function cutSleeve(gx: number, gy: number): readonly [number, number] {
  const right = gx > BODY.center;
  const x = right ? gx : CANVAS.width - gx;
  const [cuffX, cuffY] = [(SLEEVE.cuffTop[0] + SLEEVE.cuffBottom[0]) / 2, (SLEEVE.cuffTop[1] + SLEEVE.cuffBottom[1]) / 2];
  const length = Math.hypot(SLEEVE.cuffTop[0] - SLEEVE.cuffBottom[0], SLEEVE.cuffTop[1] - SLEEVE.cuffBottom[1]);
  const [tx, ty] = [(SLEEVE.cuffTop[0] - SLEEVE.cuffBottom[0]) / length, (SLEEVE.cuffTop[1] - SLEEVE.cuffBottom[1]) / length];
  const [along, up] = [(x - cuffX) * tx + (gy - cuffY) * ty, (x - cuffX) * ty - (gy - cuffY) * tx];
  // Taken from the side of the chest, clear of any emblem or buttons in the middle.
  return [BODY.center + (right ? 1 : -1) * (250 + along), 560 - up];
}

function dress({ plate, behind }: Scene, drawn: FlatGarment, places: readonly Place[], pitch: number, { lies = [], harmless = CALM, seed = 1 }: WearOptions, onSleeve = (gx: number, gy: number): readonly [number, number] => [gx, gy]): SimulatedTryOn {
  const find = <K extends Lie["kind"]>(kind: K): Extract<Lie, { kind: K }> | undefined => lies.find((l): l is Extract<Lie, { kind: K }> => l.kind === kind);
  const squash = find("squashed")?.factor ?? 1;
  const cut = (find("short-hem")?.rows ?? 0) * pitch;
  const warp = find("warped-print");
  const onDrawing = (gx: number, flatY: number): readonly [number, number] => {
    let gy = SLEEVE.shoulder[1] + (flatY - SLEEVE.shoulder[1]) / squash;
    if (cut > 0 && gy >= HEM_BAND.top - cut - 8) gy += cut;
    if (!warp) return [gx, gy];
    const w = (2 * Math.PI * warp.waves) / 900;
    // The print swims. The collar and the hem stay where they were sewn.
    const pull = warp.amount * pitch * smooth((gy - 230) / 90) * smooth((HEM_BAND.bottom + 20 - gy) / 90);
    return [gx + pull * Math.sin(gy * w + 0.7), gy + pull * 0.8 * Math.sin(gx * w * 1.3 + 1.9)];
  };

  const garment = onCloth(drawn);
  const { width, height, part, alpha, shade, u, v } = plate;
  const out: Raster = behind ? { width, height, data: behind.data.slice() } : createRaster(width, height);
  if (out.data.length !== width * height * 4) throw new Error("The photo and its plate have different sizes.");
  const nearest = places.map(() => ({ d: 24, at: null as Point | null }));
  const seen = new Float64Array(4);
  /** The step to the next pixel on the drawing, taken within one piece of cloth. */
  const step = (map: Uint16Array, i: number, by: number): number => {
    const d = part[i + by] === part[i] ? map[i + by]! - map[i]! : part[i - by] === part[i] ? map[i]! - map[i - by]! : 0;
    return clamp(d, -400, 400) / 16;
  };
  for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) {
    const i = y * width + x;
    if (!part[i] || !alpha[i]) continue;
    const body = part[i] === 1;
    const [gx, gy] = [u[i]! / 16, v[i]! / 16];
    const [ux, uy, vx, vy] = [step(u, i, 1), step(u, i, width), step(v, i, 1), step(v, i, width)];
    let [r, g, b, a] = [0, 0, 0, 0];
    for (let k = 0; k < 4; k++) {
      const [dx, dy] = [(k & 1) - 0.5, (k >> 1) - 0.5].map((d) => d * 0.5) as [number, number];
      const flat = [gx + ux * dx + uy * dy, gy + vx * dx + vy * dy] as const;
      const at = body ? onDrawing(...flat) : part[i] === 4 ? flat : onSleeve(...flat);
      sampleGarment(garment, at[0], at[1], seen);
      r += seen[0]!; g += seen[1]!; b += seen[2]!; a += seen[3]!;
    }
    if (a < 0.02) continue;
    const cover = Math.min(1, a / 4) * (alpha[i]! / 255);
    const light = shade[i]! / 128;
    const p = i * 4;
    const under = out.data[p + 3]! / 255;
    const all = cover + under * (1 - cover);
    [r, g, b].forEach((c, n) => {
      const cloth = fromLinear(clamp(LINEAR[Math.round(c / a)]! * light, 0, 1));
      out.data[p + n] = Math.round((cloth * cover + out.data[p + n]! * under * (1 - cover)) / all);
    });
    out.data[p + 3] = Math.round(all * 255);
    if (!body || places.length === 0) continue;
    const [px, py] = onDrawing(gx, gy);
    places.forEach((place, n) => {
      const d = Math.hypot(px - place.gx, py - place.gy);
      if (d < nearest[n]!.d) nearest[n] = { d, at: { x: x + 0.5, y: y + 0.5 } };
    });
  }

  softenJoins(out, plate);
  const slim = slimmer(plate, find("narrow")?.factor ?? 1);
  const image = camera(slim.picture(out), harmless, seed);
  return {
    image,
    marks: places.map(({ id, shown, looksLike }, n) => {
      const at = nearest[n]!.at;
      return { id, shown, looksLike, at: at && at.y < image.height ? { x: slim.moved(at), y: at.y } : null };
    }),
  };
}

/** Where a sleeve meets the body, the drawing jumps from one pixel to the next. A little blending hides the steps. */
function softenJoins(image: Raster, { width, height, part, alpha }: Plate): void {
  const from = image.data.slice();
  for (let y = 1; y < height - 1; y++) for (let x = 1; x < width - 1; x++) {
    const i = y * width + x;
    if (part[i] !== 1 && part[i] !== 2 && part[i] !== 3) continue;
    const around = [i - 1, i + 1, i - width, i + width];
    if (!around.some((n) => part[n] !== part[i] && part[n] && part[n] !== 4) || around.some((n) => alpha[n]! < 255)) continue;
    for (let c = 0; c < 3; c++) image.data[i * 4 + c] = (from[i * 4 + c]! * 2 + around.reduce((sum, n) => sum + from[n * 4 + c]!, 0)) / 6;
  }
}

const smooth = (t: number): number => {
  const c = clamp(t, 0, 1);
  return c * c * (3 - 2 * c);
};

/** A try-on that quietly makes the body narrower: the middle is squeezed and the arms come closer. */
function slimmer(plate: Plate, factor: number): { picture(image: Raster): Raster; moved(at: Point): number } {
  if (factor === 1) return { picture: (image) => image, moved: (at) => at.x };
  const { width, height, part } = plate;
  const rows = Array.from({ length: height }, (_, y) => {
    const row = part.subarray(y * width, (y + 1) * width);
    const [from, to] = [row.indexOf(1), row.lastIndexOf(1)];
    return from < 0 ? null : { mid: (from + to) / 2, half: (to - from) / 2 };
  });
  const first = rows.findIndex(Boolean);
  const last = rows.findLastIndex(Boolean);
  const mid = rows.reduce((sum, r) => sum + (r?.mid ?? 0), 0) / (last - first + 1);
  const halfAt = (y: number): number => {
    let [sum, n] = [0, 0];
    for (let k = y - 24; k <= y + 24; k++) {
      sum += rows[clamp(k, first + 40, last - 6)]!.half;
      n++;
    }
    return sum / n;
  };
  const table = Array.from({ length: height }, (_, y) => {
    const strength = smooth((y - first + 10) / 70) * (1 - smooth((y - last) / 260));
    return { half: halfAt(y), f: 1 - (1 - factor) * strength };
  });
  /** Where a pixel of the finished picture comes from. */
  const source = (x: number, y: number): number => {
    const { half, f } = table[y]!;
    const d = Math.abs(x - mid);
    const from = d <= half * f ? d / f : d + half * (1 - f) * (1 - smooth((d - half * f - 90) / 170));
    return mid + Math.sign(x - mid) * from;
  };
  return {
    picture(image) {
      const out = createRaster(image.width, image.height);
      for (let y = 0; y < image.height; y++) for (let x = 0; x < image.width; x++) {
        const from = clamp(source(x, y), 0, width - 1.001);
        const [x0, t] = [Math.floor(from), from % 1];
        for (let c = 0; c < 4; c++) out.data[(y * width + x) * 4 + c] = Math.round(image.data[(y * width + x0) * 4 + c]! * (1 - t) + image.data[(y * width + x0 + 1) * 4 + c]! * t);
      }
      return out;
    },
    moved: ({ x, y }) => mid + (x - mid) * table[Math.floor(y)]!.f,
  };
}

/** What a camera and a room do to a picture. None of it is a fib. */
export function camera(image: Raster, h: Harmless, seed: number): Raster {
  const height = Math.round(image.height * (1 - h.cropBottom));
  const out: Raster = { width: image.width, height, data: image.data.slice(0, image.width * height * 4) };
  if (h.blur > 0) blur(out, h.blur);
  const random = seededRandom(seed * 97 + 13);
  const tilt = random() * 6.28;
  const warm = [1 + 0.1 * h.warmth, 1, 1 - 0.16 * h.warmth] as const;
  const edge = image.height * (0.3 + random() * 0.14);
  for (let y = 0; y < out.height; y++) for (let x = 0; x < out.width; x++) {
    const [a, b] = [x / out.width - 0.5, y / image.height - 0.4];
    const shadow = 1 - h.shadow * 0.45 * smooth((x * 0.55 + y - edge - 180) / 60);
    const light = h.exposure * shadow * (1 + h.gradient * (Math.cos(tilt) * a + Math.sin(tilt) * b) * 1.4);
    const p = (y * out.width + x) * 4;
    const grain = (random() + random() - 1) * h.noise * 1.6;
    for (let c = 0; c < 3; c++) out.data[p + c] = out.data[p + c]! * light * warm[c]! + grain;
  }
  return out;
}
