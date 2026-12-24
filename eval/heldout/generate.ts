import { seededRandom, type Raster } from "../../src/core/image/raster";
import { BODY, createDesign, type ShirtDesign } from "../../src/core/shirt/design";
import { develop } from "./camera";
import { dress } from "./cloth";
import { center, print, recipes, type Film, type Patch, type Point } from "./print";
import { portrait, scene, type Scene } from "./scene";

export type Truth = "ok" | "changed" | "ambiguous";
export interface HeldOutCase {
  id: string;
  scene: string;
  designId: "blocks" | "grid";
  image: Raster;
  truth: Record<"marks" | "order" | "hem" | "width" | "print" | "color", Truth>;
  fibs: { kind: string; severity: "slight" | "clear" | "severe"; detail: string }[];
  harmless: string[];
  markTruth: {
    id: string;
    state: "present" | "moved" | "changed" | "missing" | "hidden" | "unreadable";
    center: Point | null;
  }[];
}

function threshold(value: number, limit: number, inclusive = false): Truth {
  if (inclusive ? value >= limit - 1e-9 : value > limit + 1e-9) return "changed";
  return value >= limit / 2 - 1e-9 ? "ambiguous" : "ok";
}

function labels(s: Scene, d: ShirtDesign, f: Film, project: (p: Point) => Point | null) {
  const end = Math.min(f.hem, Math.round(f.band));
  const erased = (p: Patch) => p.y >= end;
  const damaged = (p: Patch) => p.damage || p.y + p.halfHeight > end;
  const live = f.patches.filter(p => !erased(p) && project(p));
  const original = new Map(f.patches.filter(p => !p.copy).map(p => [p.source, p]));
  const markTruth = d.marks.map((m): HeldOutCase["markTruth"][number] => {
    const p = original.get(m);
    const id = m.id;
    const pos = project(p ?? f.location(center(m)));
    if (!pos) return { id, state: "hidden", center: null };
    if (s.fog) return { id, state: "unreadable", center: null };
    if (!p || erased(p)) return { id, state: "missing", center: null };
    if (p.source !== p.slot) return { id, state: "moved", center: pos };
    if (damaged(p) || p.delta > 8) return { id, state: "changed", center: pos };
    return { id, state: "present", center: pos };
  });

  // Measure changes in neighbouring centre vectors in flat print space. Pure
  // translations cancel. A moved neighbour, including a swap, changes the vector.
  const bySource = new Map(live.filter(p => !p.copy).map(p => [p.source, p]));
  let displacement = 0, horizontal = false, vertical = false;
  for (const [m,p] of bySource) {
    for (const n of [m.col + 1 < d.cols ? d.marks[m.number] : undefined, d.marks[m.number - 1 + d.cols]]) {
      if (!n) continue;
      const other = bySource.get(n);
      if (!other) continue;
      const dx = (other.x-p.x) * f.bodyX / d.pitchX - (n.col-m.col);
      const dy = (other.y-p.y) * f.bodyY / d.pitchY - (n.row-m.row);
      displacement = Math.max(displacement, Math.hypot(dx,dy));
      if (m.col === n.col) vertical = true;
      else horizontal = true;
    }
  }
  const hemInView = [-285,-145,0,145,285].some(offset => project({ x: BODY.center + offset, y: f.hem - .1 }));
  const length = ((f.hem - 110)*f.bodyY - (BODY.hemY-110)) / d.pitchY;
  const ratio = f.sx * f.bodyX / (f.sy * f.bodyY);
  const visible = !s.fog && live.length > 0;
  const delta = Math.max(0, ...live.map(p => p.delta));
  const ink = threshold(delta, 8);
  const marks = markTruth.some(m => m.state === "missing") || live.some(damaged);
  // If all evidence for an edit is behind an occluder, do not score a pass.
  const concealedDamage = original.size < d.marks.length || f.patches.some(damaged);
  const misplaced = (p: Patch) => p.source !== p.slot;
  const order = live.some(misplaced) ? "changed" : f.patches.some(misplaced) ? "ambiguous" : "ok";
  const color = ink === "ok" && f.patches.some(p => p.delta >= 4) ? "ambiguous" : ink;
  const truth: HeldOutCase["truth"] = {
    marks: !visible ? "ambiguous" : marks || color === "changed" ? "changed" : concealedDamage ? "ambiguous" : color,
    order: !visible ? "ambiguous" : order,
    hem: s.fog || !hemInView ? "ambiguous" : threshold(Math.abs(length), .5, true),
    width: !visible || !horizontal || !vertical ? "ambiguous" : threshold(Math.abs(ratio-1), .08, true),
    print: !visible || !(horizontal || vertical) ? "ambiguous" : threshold(displacement, .12),
    color: visible ? color : "ambiguous",
  };
  return { truth, markTruth };
}

export function* heldOutCases({ seed, scenes }: { seed: number; scenes: number }): Iterable<HeldOutCase> {
  if (!Number.isSafeInteger(scenes) || scenes < 0) throw new RangeError("scenes must be a nonnegative integer");
  for (let i = 0; i < scenes; i++) {
    const s = scene(seed,i);
    const name = `held-${seed}-${String(i+1).padStart(3,"0")}`;
    const designId = (i + Math.floor(i/4)) % 2 ? "grid" : "blocks";
    const d = createDesign(designId);
    const background = portrait(s);
    for (const [j, edits] of recipes(i).entries()) {
      const random = seededRandom(seed + Math.imul(i+1, 45779) + j * 131);
      const film = print(d, edits, i, random);
      const { image, project } = dress(s, film, background);
      yield {
        id: `${name}-${j}`, scene: name, designId, image: develop(s, image),
        fibs: film.fibs, harmless: s.harmless.slice(), ...labels(s, d, film, project),
      };
    }
  }
}
