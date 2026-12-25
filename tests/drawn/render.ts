/**
 * Known-lie simulator. Dresses a drawn mannequin in a flat garment, with or without injected lies,
 * and records where every printed mark truly ended up. Pictures from here are always labeled "Simulated".
 */
import { hexToRgb } from "@/core/image/color";
import { clamp, createRaster, seededRandom, type Raster } from "@/core/image/raster";
import { BODY, CANVAS, HEM_BAND, type InkColor, type ShirtDesign } from "@/core/shirt/design";
import { SLEEVE } from "@/core/shirt/shapes";
import { CALM, type Harmless, type Lie } from "@/sim/changes";
import { dressDesign, eraseLogo, recolor, sampleGarment, type FlatGarment } from "@/sim/garments";
import { blur } from "@/sim/blur";
import { blend, drawEllipse, drawLimb, onLimb, profile, roundShade, type Vec } from "./paint";
import { PICTURE, type Mannequin } from "./people";

export interface TrueMark {
  id: string;
  /** Color really printed there, or null when the lie removed the mark. */
  shown: InkColor | null;
  /** Id of the design mark whose look is printed there. */
  looksLike: string | null;
  /** Center in the picture. Null when that part of the shirt is not in view. */
  at: Vec | null;
  visible: boolean;
}

export interface SimulatedTryOn {
  image: Raster;
  marks: TrueMark[];
}

interface Body {
  centerAt(y: number): number;
  halfWidthAt(y: number): number;
  shoulderY: number;
  armpitY: number;
  waistY: number;
  arms: readonly { joint: Vec; elbow: Vec; wrist: Vec; dir: 1 | -1 }[];
}

/** Depth of the torso against its width. Sets how quickly fabric turns away at the sides. */
const DEPTH = 0.62;
const ARC = arcTable();
/** Fabric length over a quarter turn, for a torso of half-width 1. */
const QUARTER = ARC.at(-1)!;

export function renderPerson(m: Mannequin, harmless: Harmless = CALM, seed = 1): Raster {
  const out = drawMannequin(m, bodyOf(m, 1));
  return finish(out, m, { ...harmless, blur: 0.35, noise: Math.min(harmless.noise, 1.5) }, seed);
}

export function renderShirtTryOn(m: Mannequin, design: ShirtDesign, options: { lies?: readonly Lie[]; harmless?: Harmless; seed?: number } = {}): SimulatedTryOn {
  const lies = options.lies ?? [];
  const { garment, printed } = dressDesign(design, lies);
  const places = design.marks.map((mark) => {
    const print = printed.find((p) => Math.abs(p.rect.x - mark.rect.x) < 1 && Math.abs(p.rect.y - mark.rect.y) < 1);
    return { id: mark.id, shown: print?.color ?? null, looksLike: print?.color ? print.id : null, gx: mark.rect.x + mark.rect.w / 2, gy: mark.rect.y + mark.rect.h / 2 };
  });
  return dress(m, garment, places, design.pitchY || 100, lies, options.harmless ?? CALM, options.seed ?? 1);
}

export function renderGarmentTryOn(m: Mannequin, garment: FlatGarment, options: { lies?: readonly Lie[]; harmless?: Harmless; seed?: number } = {}): SimulatedTryOn {
  const lies = options.lies ?? [];
  return dress(m, recolor(eraseLogo(garment, lies), lies), [], 100, lies, options.harmless ?? CALM, options.seed ?? 1);
}

// -------------------------------------------------------------------- dressing
interface Place { id: string; shown: InkColor | null; looksLike: string | null; gx: number; gy: number }

function dress(m: Mannequin, garment: FlatGarment, places: readonly Place[], pitch: number, lies: readonly Lie[], harmless: Harmless, seed: number): SimulatedTryOn {
  const find = <K extends Lie["kind"]>(kind: K): Extract<Lie, { kind: K }> | undefined =>
    lies.find((l): l is Extract<Lie, { kind: K }> => l.kind === kind);
  const slim = find("narrow")?.factor ?? 1;
  const squash = find("squashed")?.factor ?? 1;
  const cut = (find("short-hem")?.rows ?? 0) * pitch;
  const warp = find("warped-print");

  const body = bodyOf(m, slim);
  const out = drawMannequin(m, body);
  const random = seededRandom(seed * 31 + 5);
  const folds = foldField(random, body, harmless.folds);

  const chest = m.chest * slim * 1.04;
  const scale = (m.chest * 1.04 * QUARTER) / ((BODY.right - BODY.left) / 2);
  const scaleX = scale * slim;
  const top = body.shoulderY - 4;
  const radiusAt = (y: number): number => {
    const w = body.halfWidthAt(y) * 1.05;
    return y < body.armpitY ? Math.max(w, chest) : Math.max(chest * 0.985, w);
  };
  const toGarmentY = (gyFlat: number): number => {
    let gy = SLEEVE.shoulder[1] + (gyFlat - SLEEVE.shoulder[1]) / squash;
    if (cut > 0 && gy >= HEM_BAND.top - cut - 16) gy += cut;
    return gy;
  };
  const printWarp = (gx: number, gy: number): readonly [number, number] => {
    if (!warp) return [gx, gy];
    const w = (2 * Math.PI * warp.waves) / 900;
    return [gx + warp.amount * pitch * Math.sin(gy * w + 0.7), gy + warp.amount * pitch * 0.8 * Math.sin(gx * w * 1.3 + 1.9)];
  };

  const nearest = places.map(() => ({ d: 18 / scale, at: null as Vec | null }));
  const rgba = new Float64Array(4);
  const paint = (x: number, y: number, lookup: (px: number, py: number) => readonly [number, number] | null, light: number): void => {
    let r = 0;
    let g = 0;
    let b = 0;
    let a = 0;
    for (let i = 0; i < 4; i++) {
      const at = lookup(x + 0.25 + 0.5 * (i % 2), y + 0.25 + 0.5 * (i >> 1));
      if (!at) continue;
      sampleGarment(garment, at[0], at[1], rgba);
      r += rgba[0]!;
      g += rgba[1]!;
      b += rgba[2]!;
      a += rgba[3]!;
    }
    if (a > 0.01) blend(out, x, y, (r / a) * light, (g / a) * light, (b / a) * light, a / 4);
  };

  // sleeves
  for (const arm of body.arms) {
    const length = 288 * scale;
    const reach = Math.hypot(arm.elbow.x - arm.joint.x, arm.elbow.y - arm.joint.y);
    const end = { x: arm.joint.x + ((arm.elbow.x - arm.joint.x) * length) / reach, y: arm.joint.y + ((arm.elbow.y - arm.joint.y) * length) / reach };
    const ra = m.arm * 1.24;
    const rb = m.arm * 1.32;
    for (let y = Math.floor(arm.joint.y - ra - 2); y <= end.y + rb + 2; y++) {
      for (let x = Math.floor(Math.min(arm.joint.x, end.x) - rb - 2); x <= Math.max(arm.joint.x, end.x) + rb + 2; x++) {
        const here = onLimb(x + 0.5, y + 0.5, arm.joint, end, ra, rb);
        if (here.inside < -1 || here.t > 1.02) continue;
        paint(x, y, (px, py) => {
          const { t, side, inside } = onLimb(px, py, arm.joint, end, ra, rb);
          if (t > 1 || inside < 0) return null;
          const across = 0.5 + (Math.asin(clamp(-side * arm.dir, -1, 1)) / Math.PI) * 0.98;
          const along = Math.max(0, t);
          const mix = (p: 0 | 1): number => {
            const lower = SLEEVE.armpit[p] + (SLEEVE.cuffBottom[p] - SLEEVE.armpit[p]) * along;
            const upper = SLEEVE.shoulder[p] + (SLEEVE.cuffTop[p] - SLEEVE.shoulder[p]) * along;
            return lower + (upper - lower) * (0.03 + across * 0.94);
          };
          const gx = mix(0);
          return [arm.dir === 1 ? gx : CANVAS.width - gx, mix(1)];
        }, (roundShade(-here.side) + 0.02) * (1 + folds.shade(x, y) * 0.6));
      }
    }
  }

  // torso
  // A drawing taller than the usual canvas is a longer garment.
  const longer = Math.max(0, garment.raster.height / garment.scale - CANVAS.height);
  const hemPx = top + (BODY.hemY + longer - SLEEVE.shoulder[1]) * scale * squash + 14;
  for (let y = Math.floor(top - 40 * scale); y < Math.min(out.height, hemPx + 4); y++) {
    const cx = body.centerAt(y);
    const radius = radiusAt(y);
    const flat = 1 - smooth((y - body.shoulderY) / (body.armpitY - body.shoulderY));
    const locate = (px: number, py: number): readonly [number, number] | null => {
      const [dx, dy] = folds.push(px, py);
      const side = (px + dx - cx) / radius;
      if (Math.abs(side) >= 1) return null;
      const stretch = Math.max(scaleX, (radius * QUARTER) / ((BODY.right - BODY.left) / 2));
      const round = (Math.sign(side) * arcLength(Math.abs(side)) * radius) / stretch;
      const gx = BODY.center + round * (1 - flat) + ((side * radius) / scaleX) * flat;
      const drop = 7 * (1 - side * side) * clamp((py - top) / 380, 0, 1);
      const gy = SLEEVE.shoulder[1] + (py + dy - top - drop) / scale;
      return printWarp(gx, toGarmentY(gy));
    };
    for (let x = Math.floor(cx - radius - 1); x <= cx + radius + 1; x++) {
      const side = (x + 0.5 - cx) / radius;
      const light = roundShade(side * 0.96) * (1 + folds.shade(x, y)) + 0.03;
      paint(x, y, locate, light);
      const center = locate(x + 0.5, y + 0.5);
      if (!center) continue;
      places.forEach((place, i) => {
        const d = Math.hypot(center[0] - place.gx, center[1] - place.gy);
        const slot = nearest[i]!;
        if (d < slot.d) {
          slot.d = d;
          slot.at = { x: x + 0.5, y: y + 0.5 };
        }
      });
    }
  }

  const covered = drawCoveringArm(out, m, body, harmless.arm);
  const image = finish(out, m, harmless, seed);
  return {
    image,
    marks: places.map(({ id, shown, looksLike }, i) => {
      const at = nearest[i]!.at;
      return { id, shown, looksLike, at, visible: at !== null && at.y < image.height && !covered(at) };
    }),
  };
}

// -------------------------------------------------------------------- body
function bodyOf(m: Mannequin, slim: number): Body {
  const armpitY = m.shoulderY + 88;
  const waistY = m.shoulderY + (m.crotchY - m.shoulderY) * 0.56;
  const hipY = m.crotchY - 62;
  const half = profile([
    [m.shoulderY, m.shoulder * 0.9 * slim], [m.shoulderY + 34, m.shoulder * 0.94 * slim], [armpitY, m.chest * slim],
    [waistY, m.waist * slim], [hipY, m.hip * slim], [m.crotchY + 20, m.hip * 0.97 * slim],
  ]);
  const base = PICTURE.width / 2;
  const centerAt = (y: number): number => base + m.sway * smooth((y - m.shoulderY) / (hipY - m.shoulderY));
  const arms = ([-1, 1] as const).map((dir) => {
    const angle = ((dir === -1 ? m.armAngle[0] : m.armAngle[1]) * Math.PI) / 180;
    const joint = { x: base + dir * (m.shoulder * slim - m.arm * 0.92), y: m.shoulderY + m.arm * 1.02 };
    const elbow = { x: joint.x + dir * Math.sin(angle) * 168, y: joint.y + Math.cos(angle) * 168 };
    const wrist = { x: elbow.x + dir * Math.sin(angle * 0.55) * 150, y: elbow.y + Math.cos(angle * 0.55) * 150 };
    return { joint, elbow, wrist, dir };
  });
  return { centerAt, halfWidthAt: half, shoulderY: m.shoulderY, armpitY, waistY, arms };
}

function drawMannequin(m: Mannequin, body: Body): Raster {
  const out = createRaster(PICTURE.width, PICTURE.height);
  const [a, b] = m.backdrop.map(hexToRgb) as [ReturnType<typeof hexToRgb>, ReturnType<typeof hexToRgb>];
  for (let y = 0; y < out.height; y++) {
    const floor = smooth((y - 960) / 150);
    for (let x = 0; x < out.width; x++) {
      const glow = 1.02 - 0.1 * Math.hypot((x - 330) / 768, (y - 400) / 1152);
      const p = (y * out.width + x) * 4;
      for (let c = 0; c < 3; c++) out.data[p + c] = (a[c]! + (b[c]! - a[c]!) * floor) * glow;
      out.data[p + 3] = 255;
    }
  }
  const cx = PICTURE.width / 2;
  const footY = 1092;
  for (let i = 5; i > 0; i--) {
    for (let y = footY - 6 * i; y < footY + 5 * i; y++) {
      for (let x = cx - 40 * i; x < cx + 46 * i; x++) {
        if (((x - cx) / (43 * i)) ** 2 + ((y - footY) / (5.5 * i)) ** 2 < 1) blend(out, Math.round(x), Math.round(y), 40, 34, 40, 0.06);
      }
    }
  }
  const hipX = body.centerAt(m.crotchY);
  for (const dir of [-1, 1] as const) {
    const hip = { x: hipX + dir * m.hip * 0.49, y: m.crotchY - 34 };
    const knee = { x: hipX + dir * m.hip * 0.47, y: 850 };
    const ankle = { x: hipX + dir * m.hip * 0.45, y: 1056 };
    drawEllipse(out, { x: ankle.x + dir * 6, y: footY - 8 }, 25, 17, "#1f1c22");
    drawLimb(out, hip, knee, m.hip * 0.5, m.hip * 0.36, m.trousers);
    drawLimb(out, knee, ankle, m.hip * 0.36, 24, m.trousers);
  }
  const neckTop = { x: cx, y: m.shoulderY - 62 };
  drawLimb(out, neckTop, { x: cx, y: m.shoulderY + 14 }, m.headRadius * 0.47, m.headRadius * 0.6, m.tone, 0.88);

  const under = hexToRgb(m.under);
  const trousers = hexToRgb(m.trousers);
  const skin = hexToRgb(m.tone);
  const waistline = body.waistY + 26;
  for (let y = m.shoulderY - 26; y < m.crotchY + 6; y++) {
    const slope = clamp((m.shoulderY + 4 - y) / 30, 0, 1);
    const half = body.halfWidthAt(Math.max(y, m.shoulderY)) * (1 - 0.72 * slope * slope);
    const mid = body.centerAt(y);
    for (let x = Math.floor(mid - half - 1); x <= mid + half + 1; x++) {
      const side = (x + 0.5 - mid) / half;
      const inside = half - Math.abs(x + 0.5 - mid);
      if (inside < -0.5) continue;
      const scoop = y < m.shoulderY + 62 - 46 * Math.min(1, ((x - mid) / (m.shoulder * 0.52)) ** 2) || Math.abs(x - mid) > m.shoulder * 0.7 + (y - m.shoulderY) * 0.35;
      const color = y > waistline ? trousers : scoop && y < body.armpitY ? skin : under;
      const s = roundShade(side * 0.96) * (y > waistline && y < waistline + 9 ? 0.82 : 1);
      blend(out, x, y, color[0] * s, color[1] * s, color[2] * s, inside + 0.5);
    }
  }
  for (const arm of body.arms) {
    drawLimb(out, arm.elbow, arm.wrist, m.arm * 0.82, m.arm * 0.56, m.tone);
    drawLimb(out, arm.joint, arm.elbow, m.arm, m.arm * 0.82, m.tone);
    const hand = { x: arm.wrist.x + arm.dir * 5, y: arm.wrist.y + 40 };
    drawLimb(out, arm.wrist, hand, m.arm * 0.56, m.arm * 0.5, m.tone);
  }
  drawEllipse(out, { x: cx, y: m.shoulderY - 62 - m.headRadius * 0.86 }, m.headRadius * 0.86, m.headRadius * 1.16, m.tone);
  return out;
}

/** Draws a forearm over the shirt and returns a test for which points it hides. */
function drawCoveringArm(out: Raster, m: Mannequin, body: Body, where: Harmless["arm"]): (p: Vec) => boolean {
  if (where === "none") return () => false;
  const arm = body.arms[1]!;
  const y = where === "waist" ? body.waistY + 14 : body.armpitY + 34;
  const from = { x: arm.joint.x + 34, y: y + 34 };
  const to = { x: body.centerAt(y) - m.chest * 0.42, y: y - 4 };
  const ra = m.arm * 0.86;
  const rb = m.arm * 0.6;
  drawLimb(out, { x: arm.joint.x + 10, y: arm.joint.y + 70 }, from, m.arm * 0.9, ra, m.tone);
  drawLimb(out, from, to, ra, rb, m.tone);
  const hand = { x: to.x - 40, y: to.y - 6 };
  drawLimb(out, to, hand, rb, m.arm * 0.5, m.tone);
  return (p) => onLimb(p.x, p.y, from, to, ra, rb).inside > 0 || onLimb(p.x, p.y, to, hand, rb, m.arm * 0.5).inside > 0;
}

// -------------------------------------------------------------------- fabric and camera
function foldField(random: () => number, body: Body, depth: number): { push(x: number, y: number): readonly [number, number]; shade(x: number, y: number): number } {
  const waves = Array.from({ length: 6 }, (_, i) => {
    const angle = (i % 2 ? 1 : -1) * (0.35 + random() * 0.75);
    const length = 46 + random() * 70;
    return { kx: (Math.cos(angle) * 2 * Math.PI) / length, ky: (Math.sin(angle) * 2 * Math.PI) / length, phase: random() * 6.28, cy: body.shoulderY + 90 + random() * 290, cx: 384 + (random() - 0.5) * 220, reach: 70 + random() * 90 };
  });
  const height = (x: number, y: number): number => {
    let h = 0;
    for (const w of waves) h += Math.sin(x * w.kx + y * w.ky + w.phase) * Math.exp(-((x - w.cx) ** 2 + (y - w.cy) ** 2) / (2 * w.reach * w.reach));
    return h;
  };
  return {
    push: (x, y) => [depth * 2.6 * height(x + 11, y), depth * 2.6 * height(x, y + 17)],
    shade: (x, y) => depth * 0.34 * clamp(height(x + 2, y + 1) - height(x - 2, y - 1), -0.7, 0.45),
  };
}

function finish(img: Raster, m: Mannequin, h: Harmless, seed: number): Raster {
  const height = Math.round(img.height * (1 - h.cropBottom));
  const out: Raster = { width: img.width, height, data: img.data.slice(0, img.width * height * 4) };
  blur(out, h.blur);
  const random = seededRandom(seed * 97 + 13);
  const tilt = random() * 6.28;
  const warm = [1 + 0.1 * h.warmth, 1, 1 - 0.16 * h.warmth] as const;
  const edge = m.shoulderY + 150 + random() * 160;
  for (let y = 0; y < out.height; y++) {
    for (let x = 0; x < out.width; x++) {
      const u = x / out.width - 0.5;
      const v = y / PICTURE.height - 0.4;
      const shadow = 1 - h.shadow * 0.45 * smooth((x * 0.55 + y - edge - 180) / 60);
      const light = h.exposure * shadow * (1 + h.gradient * (Math.cos(tilt) * u + Math.sin(tilt) * v) * 1.4);
      const p = (y * out.width + x) * 4;
      const grain = (random() + random() - 1) * h.noise * 1.6;
      for (let c = 0; c < 3; c++) out.data[p + c] = out.data[p + c]! * light * warm[c]! + grain;
    }
  }
  return out;
}

function smooth(t: number): number {
  const c = clamp(t, 0, 1);
  return c * c * (3 - 2 * c);
}

/** Fabric length from the front center to a sideways position, for a torso of half-width 1. */
function arcTable(): number[] {
  const steps = 512;
  const table = [0];
  let total = 0;
  let last = { x: 0, z: DEPTH };
  for (let i = 1; i <= steps; i++) {
    const x = Math.sin((i / steps) * (Math.PI / 2));
    const z = DEPTH * Math.cos((i / steps) * (Math.PI / 2));
    total += Math.hypot(x - last.x, z - last.z);
    table.push(total);
    last = { x, z };
  }
  return table;
}

function arcLength(side: number): number {
  const at = (Math.asin(clamp(side, 0, 1)) / (Math.PI / 2)) * (ARC.length - 1);
  const i = Math.min(ARC.length - 2, Math.floor(at));
  return ARC[i]! + (ARC[i + 1]! - ARC[i]!) * (at - i);
}
