import { colorDistance, hexToRgb, rgbToOklab, type Rgb } from "../../src/core/image/color";
import { BODY, CANVAS, COLOR_KEYS, COLOR_LAB, FABRIC, HEM_BAND, PALETTE, type InkColor, type Mark, type ShirtDesign } from "../../src/core/shirt/design";
import { placeDigits } from "../../src/core/shirt/digits";
import { shirtShapes, shapesToRaster } from "../../src/core/shirt/shapes";
import type { HeldOutCase } from "./generate";

export interface Point { x: number; y: number }
export interface Patch extends Point {
  source: Mark;
  slot: Mark;
  damage?: "melt" | "merge" | "garble";
  copy?: boolean;
  delta: number;
  halfHeight: number;
}

export interface Film {
  fibs: HeldOutCase["fibs"];
  patches: Patch[];
  hem: number;
  band: number;
  sx: number;
  sy: number;
  bodyX: number;
  bodyY: number;
  location: (c: Point) => Point;
  texture: Uint32Array;
}

export const center = (m: Mark): Point => ({ x: m.rect.x + m.rect.w / 2, y: m.rect.y + m.rect.h / 2 });
const packed = ([r, g, b]: Rgb) => (0xff000000 | b << 16 | g << 8 | r) >>> 0;
const white = packed(hexToRgb(FABRIC));
const bases = new Map<string, Uint32Array>();
const W = CANVAS.width;

function base(d: ShirtDesign) {
  if (!bases.has(d.id)) {
    const shapes = shirtShapes(d, []).filter(s => s.role !== "band" || s.kind === "path");
    const raw = shapesToRaster(shapes, 1);
    const pixels = new Uint32Array(W * 1600);
    pixels.set(new Uint32Array(raw.data.buffer));
    for (let y = BODY.hemY; y < 1600; y++) pixels.fill(white, y * W + BODY.left, y * W + BODY.right);
    bases.set(d.id, pixels);
  }
  return bases.get(d.id)!.slice();
}

const lengths = ["cut", "cut-redrawn", "extend"] as const;
const sizes = ["narrow-print", "short-print", "narrow-shirt", "short-shirt", "rescale"] as const;
const patterns = ["blank-row", "drop-column", "duplicate-row", "swap-columns", "swap-pair", "mirror",
  "drop-row", "blank-column", "duplicate-column", "swap-rows", "melt", "merge", "extra", "garble"] as const;
const finishes = ["one-ink", "all-inks", "desaturate", "local-warp", "global-warp"] as const;
type Edit = typeof lengths[number] | typeof sizes[number] | typeof patterns[number] | typeof finishes[number];

export function recipes(i: number): Edit[][] {
  return [[], [lengths[i % 3]!], [sizes[i % 5]!], [patterns[i % patterns.length]!],
    [finishes[(i + Math.floor(i / 5)) % 5]!],
    [patterns[(i + 7) % patterns.length]!, finishes[(i + 2) % 5]!,
      ...(i % 2 ? [lengths[(i + 1) % 3]!] : [sizes[(i + 3) % 5]!])]];
}

export function print(d: ShirtDesign, edits: Edit[], index: number, random: () => number): Film {
  const pitch = d.pitchY;
  const mid = d.originY + (d.rows - 1) * pitch / 2;
  const at = (r: number, c: number) => d.marks[r * d.cols + c]!;
  const row = 1 + Math.floor(random() * (d.rows - 3));
  const col = 1 + Math.floor(random() * (d.cols - 3));
  const target = at(row, col);
  const next = at(row, col + 1);
  const palette = new Map(COLOR_KEYS.map(k => [k, hexToRgb(PALETTE[k])]));
  const fibs: Film["fibs"] = [];
  let hem: number = BODY.hemY, band: number = HEM_BAND.top;
  let sx = 1, sy = 1, bodyX = 1, bodyY = 1;
  let warp: (y: number) => number = () => 0;
  let slots = d.marks.map(slot => ({ slot, source: slot, copy: false }));
  const damage = new Map<Mark, Patch["damage"]>();
  for (const kind of edits) {
    const add = (detail: string, severity: HeldOutCase["fibs"][number]["severity"] = "clear") =>
      fibs.push({ kind, severity, detail });
    if (kind === "cut" || kind === "cut-redrawn" || kind === "extend") {
      const rows = [0.38, 0.65, 1.15, 1.9][(index + Math.floor(index / 4)) % 4]!;
      const offset = (kind === "extend" ? 1 : -1) * rows * pitch;
      hem += offset;
      if (kind !== "cut") band += offset;
      add(`${offset < 0 ? "-" : "+"}${rows} rows, ${kind === "cut" ? "original" : "relocated"} band`,
        rows < .5 ? "slight" : rows > 1.3 ? "severe" : "clear");
    } else if (kind.includes("short") || kind.includes("narrow") || kind === "rescale") {
      const pct = [6, 10, 16, 23][index % 4]!;
      const s = 1 - pct / 100;
      if (kind === "short-shirt") bodyY = s;
      if (kind === "narrow-shirt") bodyX = s;
      if (kind === "short-print" || kind === "rescale") sy = s;
      if (kind === "narrow-print" || kind === "rescale") sx = s;
      add(`${pct}% reduction ${kind === "rescale" ? "on both axes" : kind.includes("short") ? "in height" : "in width"}`,
        pct < 8 ? "slight" : pct > 18 ? "severe" : "clear");
    } else if (kind === "one-ink" || kind === "all-inks" || kind === "desaturate") {
      const amount = [.25, .53, .82, .97][index % 4]!;
      let max = 0;
      for (const [k, rgb] of palette) {
        if (kind === "one-ink" && k !== target.color) continue;
        const [r, g, b] = rgb;
        const grey = .3 * r + .6 * g + .1 * b;
        const dest = kind === "desaturate" ? [grey, grey, grey] :
          k === "ink" ? [84, 35, 95] : [g, b, r];
        const mix = (i: number) => Math.round(rgb[i]! * (1 - amount) + dest[i]! * amount);
        const shifted: Rgb = [mix(0), mix(1), mix(2)];
        palette.set(k, shifted);
        max = Math.max(max, colorDistance(COLOR_LAB[k], rgbToOklab(...shifted)));
      }
      add(`${kind === "one-ink" ? target.color : "palette"} max ${max.toFixed(2)} OKLab x100`,
        max <= 8 ? "slight" : max > 20 ? "severe" : "clear");
    } else if (kind === "local-warp" || kind === "global-warp") {
      const a = [.10, .21, .33, .49][index % 4]!;
      warp = kind === "local-warp"
        ? y => a * pitch * Math.exp(-(((y - center(target).y) / (.84 * pitch)) ** 2))
        : y => a * pitch * Math.sin((y - d.originY) * Math.PI / (2.5 * pitch));
      add(`${a} pitch peak lateral displacement`, a < .15 ? "slight" : a > .35 ? "severe" : "clear");
    } else if (kind === "melt" || kind === "merge" || kind === "garble") {
      damage.set(target, kind);
      if (kind === "merge") damage.set(next, kind);
      add(kind === "garble" ? `${target.id}, 100% of glyph replaced` :
        kind === "merge" ? `${target.id} + ${next.id}, bridge across 0.23 pitch` : `${target.id}, blob radius 0.42 pitch`);
    } else if (kind === "swap-pair" || kind === "mirror") {
      for (const p of slots) {
        if (kind === "mirror") p.source = at(p.slot.row, d.cols - 1 - p.slot.col);
        else if (p.slot === target) p.source = next;
        else if (p.slot === next) p.source = target;
      }
      add(kind === "mirror" ? "100% horizontal reflection" : `${target.id} and ${next.id}, 1 pitch`, kind === "mirror" ? "severe" : "clear");
    } else if (kind === "extra") {
      add("1 invented square, 0.52 pitch wide");
    } else {
      const axis = kind.endsWith("row") || kind.endsWith("rows") ? "row" : "col";
      const t = target[axis];
      const n = axis === "row" ? d.rows : d.cols;
      slots = slots.filter(p => {
        const k = p.slot[axis];
        let from = k;
        if (kind.startsWith("blank") && k === t) return false;
        if (kind.startsWith("drop") && k >= t) from++;
        if (kind.startsWith("swap") && (k === t || k === t + 1)) from = 2 * t + 1 - k;
        if (kind.startsWith("duplicate") && k === t + 1) {
          from = t;
          p.copy = true;
        }
        if (from >= n) return false;
        p.source = axis === "row" ? at(from, p.slot.col) : at(p.slot.row, from);
        return true;
      });
      add(`1 ${axis === "row" ? "row" : "column"} at ${t + 1}${kind.startsWith("swap") || kind.startsWith("duplicate") ? " and " + (t + 2) : ""}`);
    }
  }
  const texture = base(d);
  const ink = (key: InkColor) => packed(palette.get(key)!);
  // The dark registration marks use the same ink as the dark squares.
  if (ink("ink") !== packed(hexToRgb(PALETTE.ink))) {
    const original = packed(hexToRgb(PALETTE.ink));
    for (let i = 0; i < texture.length; i++) if (texture[i] === original) texture[i] = ink("ink");
  }
  const patches: Patch[] = [];
  const location = ({ x, y }: Point) => ({
    x: BODY.center + sx * (x + warp(y) - BODY.center), y: mid + sy * (y - mid),
  });
  const draw = (source: Mark, slot: Mark, copy: boolean, extra = false) => {
    const c = center(slot);
    const x = extra ? BODY.center + 2.32 * pitch + (d.cols - 4) * pitch / 2 : c.x;
    const y = extra ? mid : c.y;
    const side = extra ? .52 * pitch : source.rect.w;
    const color = extra ? "pink" : source.color;
    const fill = ink(color);
    const digit = color === "yellow" ? ink("ink") : white;
    const defect = damage.get(slot);
    const p: Patch = {
      source, slot, copy, ...location({ x, y }),
      delta: colorDistance(COLOR_LAB[color], rgbToOklab(...palette.get(color)!)), halfHeight: side * sy / 2,
      ...(defect ? { damage: defect } : {}),
    };
    if (!extra) patches.push(p);
    const digits = placeDigits(extra ? 0 : defect === "garble" ? 88 : source.number, { x: -side/2, y: -side/2, w: side, h: side });
    const mirror = edits.includes("mirror");
    for (let j = Math.floor(p.y - pitch * .53); j <= p.y + pitch * .53; j++) {
      if (j >= Math.round(band)) break;
      const v = (j + .5 - p.y) / sy;
      const cx = BODY.center + sx * (x + warp(y + v) - BODY.center);
      let l = -side/2, r = side/2;
      if (defect === "melt") {
        if (Math.abs(v) >= .47 * pitch) continue;
        const rad = .42 * pitch * Math.sqrt(1 - (v / (.47 * pitch)) ** 2);
        l = -rad + .09 * pitch * Math.sin(v * .13);
        r = rad + .06 * pitch * Math.cos(v * .19);
      } else if (Math.abs(v) > side / 2) continue;
      if (defect === "merge" && Math.abs(v) < side * .38) {
        if (slot === target) r = pitch / 2;
        else l = -pitch / 2;
      }
      const line = j * W;
      texture.fill(fill, line + Math.round(cx + l * sx), line + Math.round(cx + r * sx));
      if (defect === "melt") continue;
      for (const { contours } of digits) {
        // Where this row of the texture crosses the outlines, ink starts and stops.
        const glitch = defect === "garble" ? side * .14 * Math.sin(.34 * v) : 0;
        const crossings = contours.flatMap(o => o.flatMap(([ax, ay], i) => {
          const [bx, by] = o[(i + 1) % o.length]!;
          return ay > v !== by > v ? [ax + ((v - ay) / (by - ay)) * (bx - ax)] : [];
        })).map(u => (mirror ? -u : u) + glitch).sort((m, n) => m - n);
        for (let k = 0; k + 1 < crossings.length; k += 2) {
          texture.fill(digit, line + Math.round(cx + crossings[k]! * sx), line + Math.round(cx + crossings[k + 1]! * sx));
        }
      }
    }
  };
  for (const p of slots) draw(p.source, p.slot, p.copy);
  if (edits.includes("extra")) draw(target, target, false, true);
  for (let j = Math.round(band); j < Math.round(band + HEM_BAND.bottom - HEM_BAND.top); j++) {
    texture.fill(ink("ink"), j * W + BODY.left, j * W + BODY.right);
  }
  return { texture, patches, fibs, sx, sy, bodyX, bodyY, band, hem, location };
}
