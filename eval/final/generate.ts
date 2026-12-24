import { seededRandom, type Raster } from "../../src/core/image/raster";
import { BODY, createDesign, type Rect, type ShirtDesign } from "../../src/core/shirt/design";
import { wardrobe, type Garment } from "./products";
import { editShirt, effects, original, type Edit } from "./shirts";
import { pick, studio, type Frame } from "./studio";

export type Truth = "ok" | "changed" | "ambiguous" | "unseen";
export interface ShirtCase {
  id: string;
  scene: string;
  designId: "blocks" | "grid";
  image: Raster;
  fib: string | null;
  isFib: boolean | "ambiguous";
  truth: Record<"marks" | "order" | "hem" | "width" | "print" | "color" | "numbers", Truth>;
  conditions: string[];
}
export interface ProductCase {
  id: string;
  scene: string;
  productId: string;
  before: Raster;
  shirt: Raster;
  image: Raster;
  fib: string | null;
  isFib: boolean | "ambiguous";
  truth: Record<"color" | "length" | "silhouette" | "print" | "logo", Truth>;
  conditions: string[];
}

type Setup = ReturnType<typeof studio>;
const inside = (r: Rect, x: number, y: number) => x >= r.x && x <= r.x + r.w && y >= r.y && y <= r.y + r.h;
const readable = (yes: boolean): Truth => yes ? "ok" : "unseen";

interface Witness { visible: number; different: number }
function measure(view: Frame, reference: Frame, region: (x: number, y: number) => boolean): Witness {
  let visible = 0, different = 0;
  const a = view.image.data, b = reference.image.data;
  for (let i = 0; i < view.count; i++) {
    if (!region(view.x[i]!, view.y[i]!)) continue;
    visible++;
    const k = view.pixel[i]!;
    if (Math.max(Math.abs(a[k]! - b[k]!), Math.abs(a[k + 1]! - b[k + 1]!), Math.abs(a[k + 2]! - b[k + 2]!)) >= 29) different++;
  }
  return { visible, different };
}

// Require both a visible surface and an actual difference after focus and JPEG.
// Use the old surface as well for cuts, where the removed cloth has no samples.
function witness(s: Setup, view: Frame, reference: Frame, region: (x: number, y: number) => boolean,
                 expectedArea: number, marginal = false): Truth {
  const a = measure(view, reference, region), b = measure(reference, view, region);
  const coverage = Math.max(a.visible, b.visible) / (expectedArea * s.area);
  const different = Math.max(a.different, b.different);
  if (coverage < .09 || different < 9) return "unseen";
  if (coverage < .32 || different < 32 || marginal) return "ambiguous";
  return "changed";
}

function editLabel(truth: Record<string, Truth>): true | "ambiguous" {
  return Object.values(truth).includes("changed") ? true : "ambiguous";
}

function shirtTruth(s: Setup, design: ShirtDesign, view: Frame, reference: Frame, edit?: Edit): ShirtCase["truth"] {
  const hem = edit?.cloth.hemY ?? BODY.hemY;
  const field = measure(view, view, (x, y) => x > 397 && x < 903 && y > 326 && y < 1194).visible;
  const band = measure(view, view, (_, y) => y > hem - 98).visible;
  const enough = field > 125000 * s.area;
  // Numeral strokes disappear well before large colored areas do.
  const legible = design.marks[0]!.rect.h * .48 * s.zoom * (edit?.numeralScale ?? 1) >= 7 + s.blur * 5;
  const truth: ShirtCase["truth"] = {
    marks: readable(enough), order: readable(enough), hem: readable(band > 17000 * s.area),
    width: readable(enough), print: readable(enough), color: readable(enough), numbers: readable(enough && legible),
  };
  if (!edit) return truth;
  for (const key of Object.keys(edit.targets) as (keyof ShirtCase["truth"])[]) {
    const boxes = edit.targets[key]!;
    if (truth[key] === "unseen") continue;
    const area = boxes.reduce((a, r) => a + r.w * r.h, 0);
    truth[key] = witness(s, view, reference, (x, y) => boxes.some(r => inside(r, x, y)), area, edit.marginal);
  }
  return truth;
}

function productTruth(s: Setup, g: Garment, view: Frame, reference: Frame,
                      feature?: keyof ProductCase["truth"]): ProductCase["truth"] {
  const edge = (x: number, y: number) => {
    if (y < 675 || y > g.hemY - 24) return false;
    const col = Math.floor((x + (x < 650 ? -75 : 75)) * g.scale);
    return (g.flat.data[(Math.floor(y * g.scale) * g.flat.width + col) * 4 + 3] ?? 0) < 96;
  };
  const body = (x: number, y: number) => x > 324 && x < 976 && y > 270 && y < g.hemY;
  const bottom = (_: number, y: number) => y > g.hemY - 74;
  const logo = g.logo;
  const region = {
    color: body, print: body, length: bottom, silhouette: edge,
    logo: logo ? (x: number, y: number) => inside(logo, x, y) : body,
  };
  const area = {
    color: 652 * (g.hemY - 270), print: 652 * (g.hemY - 270), length: 74 * 760,
    silhouette: 150 * Math.max(1, g.hemY - 699), logo: logo ? logo.w * logo.h : 652 * (g.hemY - 270),
  };
  const assess = (key: keyof ProductCase["truth"]): Truth => {
    if (key === "logo" && logo && Math.min(logo.w, logo.h) * s.zoom < 6 + s.blur * 4) return "unseen";
    const visible = measure(view, view, region[key]).visible;
    if (visible < .17 * area[key] * s.area) return "unseen";
    return feature === key ? witness(s, view, reference, region[key], area[key]) : "ok";
  };
  return { color: assess("color"), print: assess("print"), length: assess("length"),
    silhouette: assess("silhouette"), logo: assess("logo") };
}

const serial = (family: string, scene: number) => family + "-" + String(scene + 1).padStart(4, "0");
const sceneSeed = (seed: number, i: number) => (seed ^ Math.imul(i + 1, 0x9e3779b1)) >>> 0;

/** `only` picks scenes by number, so several processes can share one run. Each scene comes out the same either way. */
export function* shirtCases(o: { seed: number; scenes: number; only?: (scene: number) => boolean }): Iterable<ShirtCase> {
  const offset = Math.floor(seededRandom(o.seed)() * effects.length);
  for (let i = 0; i < o.scenes; i++) {
    if (o.only && !o.only(i)) continue;
    const scene = serial("shirt", i);
    const designId = (i + o.seed) % 2 ? "grid" : "blocks";
    const design = createDesign(designId);
    const seed = sceneSeed(o.seed, i), random = seededRandom(seed ^ 0x516f);
    const s = studio(seed, i % 3, pick(random, ["#3c4b66", "#55444c", "#365568", "#534a3e"]));
    const reference = s.dress(original(design));
    const common = { scene, designId, conditions: s.conditions } as const;
    yield { ...common, id: scene + "-0", image: reference.image, fib: null, isFib: false,
      truth: shirtTruth(s, design, reference, reference) };
    for (let j = 0; j < 5; j++) {
      // Rotate which difficulty receives each edit on successive passes.
      const effect = effects[(offset + i * 5 + j + Math.floor(i / 3) * 7) % effects.length]!;
      const edit = editShirt(design, effect, random);
      const view = s.dress(edit.cloth);
      const truth = shirtTruth(s, design, view, reference, edit);
      yield { ...common, id: scene + "-" + (j + 1), image: view.image, fib: edit.name, isFib: editLabel(truth), truth };
    }
  }
}

export function* productCases(o: { seed: number; scenes: number; garments: readonly Garment[]; only?: (scene: number) => boolean }): Iterable<ProductCase> {
  if (!o.garments.length) return;
  for (let i = 0; i < o.scenes; i++) {
    if (o.only && !o.only(i)) continue;
    const scene = serial("product", i);
    const g = o.garments[i % o.garments.length]!;
    const seed = sceneSeed(o.seed ^ 0x724bb3, i), random = seededRandom(seed ^ 0x715e);
    const { trousers, variants, alter } = wardrobe(g, random);
    const s = studio(seed, (i + Math.floor(i / o.garments.length) * (o.garments.length % 3 === 0 ? 1 : 0)) % 3, trousers);
    const before = s.dress(original(createDesign("plain"))).image;
    const shirt = s.dress(original(createDesign("blocks"))).image;
    const reference = s.dress(g);
    const common = { scene, productId: g.id, before, shirt, conditions: s.conditions };
    yield { ...common, id: scene + "-0", image: reference.image, fib: null, isFib: false,
      truth: productTruth(s, g, reference, reference) };
    for (const [j, variant] of variants.entries()) {
      const { name, cloth, feature } = alter(variant);
      const view = s.dress(cloth);
      const truth = productTruth(s, g, view, reference, feature);
      yield { ...common, id: scene + "-" + (j + 1), image: view.image, fib: name, isFib: editLabel(truth), truth };
    }
  }
}
