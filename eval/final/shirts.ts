import { hexToRgb, type Rgb } from "../../src/core/image/color";
import { createRaster, type Raster } from "../../src/core/image/raster";
import { BODY, FABRIC, HEM_BAND, PALETTE, type Rect, type ShirtDesign } from "../../src/core/shirt/design";
import { fillPolygon, shapesToRaster, shirtShapes } from "../../src/core/shirt/shapes";
import type { ShirtCase } from "./generate";
import { pick, type Cloth, type Random } from "./studio";

const scale = .5;
const white = hexToRgb(FABRIC);
const ink = hexToRgb(PALETTE.ink);
const cache = new Map<string, Cloth>();
export function original(design: ShirtDesign): Cloth {
  let cloth = cache.get(design.id);
  if (!cloth) {
    const resolution = design.id === "plain" ? .34 : scale;
    const flat = shapesToRaster(shirtShapes(design), resolution);
    if (design.id === "plain") {
      for (let i = 0; i < flat.data.length; i += 4) {
        const grey = flat.data[i]! * .57;
        flat.data[i] = flat.data[i + 1] = flat.data[i + 2] = grey;
      }
    }
    cloth = { flat, scale: resolution, hemY: BODY.hemY, girth: design.id === "plain" ? .91 : 1 };
    cache.set(design.id, cloth);
  }
  return cloth;
}

export const effects = [
  "hem", "width", "bare row", "closed gap", "duplicate row",
  "missing squares", "blobs", "joined squares", "swap", "mirror",
  "waves", "ink drift", "scribbles", "wrong patch", "small print",
] as const;
type Effect = typeof effects[number];
export interface Edit {
  cloth: Cloth;
  name: string;
  // Witness regions are in artwork units, before posing.
  targets: Partial<Record<keyof ShirtCase["truth"], Rect[]>>;
  marginal?: boolean;
  numeralScale?: number;
}

function paint(flat: Raster, r: Rect, color: Rgb) {
  const { x, y, w, h } = r;
  fillPolygon(flat, [[x, y], [x + w, y], [x + w, y + h], [x, y + h]].map(([u, v]) =>
    [u! * scale, v! * scale] as const), color);
}

function resizeHem(design: ShirtDesign, random: Random): Edit {
  const base = original(design);
  const rows = pick(random, [.5, .75, 1, 1.5, 2, 2.5]) * (random() < .5 ? -1 : 1);
  const shift = rows * design.pitchY;
  const hemY = BODY.hemY + shift;
  const flat = createRaster(base.flat.width, Math.ceil((hemY + 3) * scale));
  const bandY = HEM_BAND.top + shift;
  const unchanged = Math.floor(Math.min(HEM_BAND.top, bandY) * scale);
  flat.data.set(base.flat.data.subarray(0, unchanged * flat.width * 4));
  const band = { x: BODY.left, w: BODY.right - BODY.left, y: unchanged / scale, h: hemY - unchanged / scale };
  paint(flat, band, white);
  paint(flat, { ...band, y: bandY, h: HEM_BAND.bottom - HEM_BAND.top }, ink);
  const clipped = design.marks.filter(m => m.rect.y + m.rect.h > bandY).map(m => m.rect);
  return {
    cloth: { flat, scale, hemY }, name: `hem ${rows > 0 ? "+" : ""}${rows} ${Math.abs(rows) === 1 ? "row" : "rows"}`, marginal: Math.abs(rows) === .5,
    targets: { hem: [{ ...band, y: bandY, h: 94 }], ...(clipped.length ? { marks: clipped } : {}) },
  };
}

export function editShirt(design: ShirtDesign, effect: Effect, random: Random): Edit {
  if (effect === "hem") return resizeHem(design, random);
  const base = original(design);
  const flat = { ...base.flat, data: base.flat.data.slice() };
  const cloth = { ...base, flat };
  const { marks, rows, cols, pitchY } = design;
  const rects = marks.map(m => m.rect);
  const row = 1 + Math.floor(random() * (rows - 2));
  const rowRects = rects.slice(row * cols, row * cols + cols);
  const at = (x: number, y: number) => (Math.floor(y * scale) * flat.width + Math.floor(x * scale)) * 4;
  const copy = (dest: number, source: number) => {
    for (let c = 0; c < 4; c++) flat.data[dest + c] = base.flat.data[source + c]!;
  };
  const replace = (from: Rect, to: Rect) => {
    const dx = from.x - to.x, dy = from.y - to.y;
    for (let y = to.y - 3; y < to.y + to.h + 3; y += 1 / scale) {
      for (let x = to.x - 3; x < to.x + to.w + 3; x += 1 / scale) copy(at(x, y), at(x + dx, y + dy));
    }
  };
  const erase = (r: Rect) => paint(flat, { x: r.x - 3, y: r.y - 3, w: r.w + 6, h: r.h + 6 }, white);

  if (effect === "bare row" || effect === "closed gap" || effect === "duplicate row") {
    const closed = effect === "closed gap", duplicate = effect === "duplicate row";
    const changed = closed ? rects.slice(row * cols) : rowRects;
    for (let i = 0; i < changed.length; i++) {
      const source = rects[(row + (duplicate ? -1 : 1)) * cols + i];
      if ((closed || duplicate) && source) replace(source, changed[i]!);
      else erase(changed[i]!);
    }
    return { name: effect, cloth, targets: {
      ...(!duplicate ? { marks: closed ? changed.slice(-cols) : changed } : {}), ...(closed || duplicate ? { order: changed } : {}),
    } };
  }

  if (effect === "swap") {
    const otherRow = (row + 1 + Math.floor(random() * (rows - 1))) % rows;
    const whole = random() < .5;
    const left = whole ? rowRects : [pick(random, rowRects)];
    const right = whole ? rects.slice(otherRow * cols, (otherRow + 1) * cols) :
      [pick(random, marks.filter(m => m.row !== row && m.color !== marks[rects.indexOf(left[0]!)]!.color)).rect];
    left.forEach((r, i) => { replace(r, right[i]!); replace(right[i]!, r); });
    return { name: whole ? "swap rows" : "swap squares", cloth, targets: { order: [...left, ...right] } };
  }

  if (effect === "missing squares" || effect === "blobs" || effect === "joined squares") {
    const count = 1 + Math.floor(random() * 6);
    const pool = marks.slice();
    const changed: Rect[] = [];
    if (effect === "joined squares") {
      const start = row * cols + Math.floor(random() * (cols - 1));
      const a = marks[start]!, b = marks[start + 1]!;
      paint(flat, { x: a.rect.x + a.rect.w - 6, y: a.rect.y + 7, w: design.pitchX - a.rect.w + 12, h: a.rect.h - 14 }, hexToRgb(PALETTE[a.color]));
      changed.push({ x: a.rect.x + a.rect.w - 6, y: a.rect.y, w: design.pitchX - a.rect.w + 12, h: a.rect.h });
    } else for (let i = 0; i < count; i++) {
      const m = pool.splice(Math.floor(random() * pool.length), 1)[0]!;
      const r = m.rect;
      changed.push(r);
      erase(r);
      if (effect === "blobs") {
        fillPolygon(flat, Array.from({ length: 30 }, (_, j) => {
          const a = j * Math.PI / 15, radius = .48 + .095 * Math.cos(a * 3 + i) + .04 * Math.cos(a * 5);
          return [(r.x + r.w * (.5 + radius * Math.cos(a))) * scale,
                  (r.y + r.h * (.5 + radius * Math.sin(a))) * scale] as const;
        }), hexToRgb(PALETTE[m.color]));
      }
    }
    return { name: effect === "joined squares" ? effect : `${effect} (${count})`, cloth,
      targets: { marks: changed, ...(effect === "blobs" ? { numbers: changed } : {}) } };
  }

  if (effect === "scribbles") {
    const changed = random() < .5 ? rowRects : rects;
    for (const r of changed) {
      const mark = marks[rects.indexOf(r)]!;
      paint(flat, r, hexToRgb(PALETTE[mark.color]));
      const phase = random() * 5;
      const line = Array.from({ length: 20 }, (_, i) =>
        [r.x + r.w * (.18 + i * .034), r.y + r.h * (.48 + .22 * Math.sin(i * .95 + phase) + .08 * Math.cos(i * 2))] as const);
      const points = [...line, ...line.slice().reverse().map(([x, y]) => [x + .052 * r.w, y + .075 * r.h] as const)];
      fillPolygon(flat, points.map(([x,y]) => [x * scale, y * scale]), mark.color === "yellow" ? ink : white);
    }
    return { name: effect, cloth, targets: { numbers: changed } };
  }

  if (effect === "ink drift" || effect === "wrong patch") {
    if (effect === "wrong patch") {
      const col = Math.floor(random() * (cols - 2));
      const patch = marks.filter(m => m.row >= row && m.row <= row + 1 && m.col >= col && m.col <= col + 2);
      const recolored = patch.map(m => ({ ...m, color: pick(random, marks.filter(t => t.color !== m.color)).color }));
      for (const s of shirtShapes(design, recolored)) {
        if (s.kind === "rect" && s.markId) paint(flat, s.rect, hexToRgb(s.fill));
      }
      return { name: effect, cloth, targets: { color: patch.map(m => m.rect) } };
    }
    const color = pick(random, marks.filter(m => m.color !== "ink")).color;
    const all = random() < .4;
    const change = pick(random, ["hue", "saturation", "lightness"]);
    const changed: Rect[] = [];
    for (const m of marks) {
      if ((!all && m.color !== color) || m.color === "ink") continue;
      changed.push(m.rect);
      const [r, g, b] = hexToRgb(PALETTE[m.color]);
      const neutral = (r + g + b) / 3;
      const next = change === "hue" ? [b, r, g] : [r, g, b].map(c => change === "saturation" ? c * .31 + neutral * .69 : c * .63);
      const box = m.rect;
      for (let y = box.y; y < box.y + box.h; y += 1 / scale) {
        for (let x = box.x; x < box.x + box.w; x += 1 / scale) {
          const i = at(x, y);
          if (Math.abs(flat.data[i]! - r) + Math.abs(flat.data[i + 1]! - g) + Math.abs(flat.data[i + 2]! - b) < 60) flat.data.set(next, i);
        }
      }
    }
    return { name: change + " drift", cloth, targets: { color: changed } };
  }

  const factor = .15 + random() * .20;
  const small = effect === "small print";
  const width = small || effect === "width" ? 1 + factor * (small || random() < .5 ? -1 : 1) : 1;
  const middle = design.originY + (rows - 1) * pitchY / 2;
  const panel = { x: 303, y: 304, w: 694, h: 921 };
  for (let j = Math.round(panel.y * scale); j < (panel.y + panel.h) * scale; j++) {
    for (let i = Math.round(panel.x * scale); i < (panel.x + panel.w) * scale; i++) {
      const x = (i + .5) / scale - 650, y = (j + .5) / scale;
      const u = 650 + (effect === "mirror" ? -x : x / width) + (effect === "waves" ? 31 * Math.sin(y / 65) : 0);
      const v = middle + (y - middle) / (small ? width : 1) + (effect === "waves" ? 19 * Math.sin(x / 58 + y / 180) : 0);
      const k = (j * flat.width + i) * 4;
      if (Math.abs(u - 650) > 273 || v < 310 || v > 1212) flat.data.set(white, k);
      else copy(k, at(u, v));
    }
  }
  const targets = effect === "mirror" ? { order: rects, numbers: rects } :
    effect === "waves" ? { print: [panel] } : { width: [panel], ...(small ? { print: [panel] } : {}) };
  return { name: width === 1 ? effect : `${effect} ${Math.round(width * 100)}%`, cloth, targets, numeralScale: Math.min(width, 1), marginal: width !== 1 && factor < .17 };
}
