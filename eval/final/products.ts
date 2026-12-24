import { hexToRgb, type Rgb } from "../../src/core/image/color";
import { BODY, type Rect } from "../../src/core/shirt/design";
import { fillPolygon } from "../../src/core/shirt/shapes";
import { pick, type Cloth, type Random } from "./studio";

export interface Garment extends Cloth { id: string; logo: Rect | null }
export type Feature = "color" | "length" | "silhouette" | "print" | "logo";
type Variant = "color" | "short" | "long" | "slim" | "wide" | "plain" | "repeat" | "replace" | "erase";
const contains = (r: Rect | null, x: number, y: number) =>
  r && x >= r.x - 2 && x <= r.x + r.w + 2 && y >= r.y - 2 && y <= r.y + r.h + 2;
const distance = (a: Rgb, b: Rgb) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);

// Find the modal dye in the drawing, excluding the decal, collar, seams
// and transparent exterior. Long, uniform runs across the chest are stripes.
function textile(g: Garment) {
  const { scale, flat, logo } = g;
  const freq = new Map<number, number>();
  const samples: number[][] = [];
  for (let y = 286; y < g.hemY - 46; y += 5) {
    const line: number[] = [];
    for (let x = 352; x < 950; x += 7) {
      if (contains(logo, x, y)) continue;
      const i = 4 * (Math.floor(y * scale) * flat.width + Math.floor(x * scale));
      if (flat.data[i + 3]! < 240) continue;
      const c = (flat.data[i]! << 16) | (flat.data[i + 1]! << 8) | flat.data[i + 2]!;
      freq.set(c, (freq.get(c) ?? 0) + 1);
      line.push(c);
    }
    samples.push(line);
  }
  const dominant = [...freq].sort((a, b) => b[1] - a[1])[0]?.[0];
  if (dominant === undefined) throw new Error("No opaque fabric on " + g.id);
  const rgb = (n: number): Rgb => [n >> 16, (n >> 8) & 255, n & 255];
  const base = rgb(dominant);
  let total = 0, print = 0, bands = 0;
  for (const line of samples) {
    const contrast = line.filter(c => distance(rgb(c), base) > 25).length;
    total += line.length;
    print += contrast;
    if (contrast > .86 * line.length) bands += contrast;
  }
  return { base, patterned: print > .016 * total, striped: bands > print * .76 };
}

export function wardrobe(g: Garment, random: Random) {
  const { scale, flat, logo } = g;
  const { base, patterned, striped } = textile(g);
  const dye = pick(random, ["#bb2949", "#076b6d", "#d69030", "#5f48b2", "#8cc2e0", "#eae0c8"]
    .map(hexToRgb).filter(c => distance(c, base) > 128));
  const pants = ["#394f69", "#584244", "#918370", "#25313f", "#536751", "#aba69e"];
  const trousers = pants.sort((a, b) => {
    const contrast = (v: Rgb) => Math.min(distance(v, base), distance(v, dye));
    return contrast(hexToRgb(b)) - contrast(hexToRgb(a));
  })[0]!;
  const lengths: Variant[] = random() < .5 ? ["short", "long"] : ["long", "short"];
  const widths: Variant[] = random() < .5 ? ["slim", "wide"] : ["wide", "slim"];
  const variants: Variant[] = ["color", lengths[0]!, widths[0]!];
  if (logo) variants.push("erase", "replace");
  if (patterned) variants.push("repeat", "plain");
  if (logo && patterned) variants.splice(4, 1);
  if (variants.length < 5) variants.push(lengths[1]!, widths[1]!);

  function alter(variant: Variant): { cloth: Cloth; feature: Feature; name: string } {
    if (variant === "short" || variant === "long") {
      const change = (variant === "short" ? -1 : 1) * (.12 + .18 * random());
      const hemY = g.hemY + change * (g.hemY - BODY.shoulderY);
      const stretchFrom = Math.min(hemY - 110, Math.max(440, logo ? logo.y + logo.h + 5 : 0));
      return { cloth: { ...g, hemY, stretchFrom, sourceHem: g.hemY },
        feature: "length", name: `${variant} ${Math.round(Math.abs(change) * 100)}%` };
    }
    if (variant === "slim" || variant === "wide") {
      const change = (variant === "slim" ? -1 : 1) * (.19 + .074 * random());
      return { cloth: { ...g, girth: 1 + change }, feature: "silhouette", name: `${variant} ${Math.round(Math.abs(change) * 100)}%` };
    }
    const canvas = { ...flat, data: flat.data.slice() };
    const cloth = { ...g, flat: canvas };
    const decal = variant === "erase" || variant === "replace";
    const data = canvas.data;
    for (let row = 0; row < flat.height; row++) {
      const y = (row + .5) / scale;
      for (let col = 0; col < flat.width; col++) {
        const x = (col + .5) / scale, i = 4 * (row * flat.width + col);
        if (!data[i + 3] || (variant !== "color" && Boolean(contains(logo, x, y)) !== decal)) continue;
        if (variant === "color") {
          const d = Math.abs(data[i]! - base[0]) + Math.abs(data[i + 1]! - base[1]) + Math.abs(data[i + 2]! - base[2]);
          if (d < 65) for (let c = 0; c < 3; c++) data[i + c]! += dye[c]! - base[c]!;
        } else if (variant === "repeat") {
          // Keep the boundary of the fabric fixed while enlarging the repeat.
          const u = striped ? x : 650 + (x - 650) / 1.5;
          const v = 550 + (y - 550) / 1.5;
          const source = 4 * (Math.floor(v * scale) * flat.width + Math.floor(u * scale));
          if (flat.data[source + 3]! > 220 && !contains(logo, u, v)) {
            for (let c = 0; c < 3; c++) data[i + c] = flat.data[source + c]!;
          } else data.set(base, i);
        } else if (decal && patterned && logo) {
          const u = x + (logo.x < 650 ? 1 : -1) * (logo.w + 9);
          const source = 4 * (row * flat.width + Math.floor(u * scale));
          if (flat.data[source + 3]! > 220) for (let c = 0; c < 3; c++) data[i + c] = flat.data[source + c]!;
          else data.set(base, i);
        } else data.set(base, i);
      }
    }
    if (variant === "replace" && logo) {
      const contrast: Rgb = base[0] + base[1] + base[2] > 395 ? [47, 28, 63] : [255, 225, 132];
      const points = [[.03,.25],[.48,.48],[.97,.05],[.67,.83],[.46,.98]];
      fillPolygon(canvas, points.map(([x, y]) => [(logo.x + x! * logo.w) * scale, (logo.y + y! * logo.h) * scale]), contrast);
    }
    const name = decal ? variant + " logo" : variant === "color" ? "new dye" :
      variant === "plain" ? "lost pattern" : striped ? "stripe spacing" : "larger repeat";
    return { cloth, name, feature: decal ? "logo" : variant === "color" ? "color" : "print" };
  }
  return { trousers, variants: variants.slice(0, 5), alter };
}
