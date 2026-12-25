/**
 * Halfmoon Supply, a made-up sample shop. Six garments drawn from code on the test-shirt canvas,
 * so the simulator can dress a person in any of them:
 * wearGarment(person, { raster: productRaster(id, 0.5), scale: 0.5 }).
 * No red or orange anywhere: our interface keeps those for warnings.
 */
import type { Raster } from "@/core/image/raster";
import { BODY } from "@/core/shirt/design";
import { shapesToRaster, shapesToSvg, withoutSeams, type Shape } from "@/core/shirt/shapes";
import {
  darker, drawBlocks, drawCheck, drawEmblem, drawFerns, drawStripes, drawTrims, garmentPainter, HALFMOON_EMBLEM, silhouette, type Painter,
} from "./drawings";
import type { CatalogProduct, ProductId } from "./types";

const NAVY = "#1f2f5c";
const MINT = "#cfeee0";
const OFF_WHITE = "#f6f3ea";
const INK = "#16131c";
const BOXY_HEM = 1120;

export const PRODUCTS: readonly CatalogProduct[] = [
  {
    id: "harbor-stripe-tee",
    name: "Harbor Stripe Tee",
    title: "Harbor Stripe Tee: short-sleeve T-shirt in cream with 11 even navy stripes",
    tryOnTitle: "Navy striped T-shirt",
    price: "$38",
    blurb: "A cream tee with even navy stripes below a plain shoulder yoke.",
    hemY: BODY.hemY,
    logo: null,
    stripes: 11,
    baseColor: "#f4efe2",
  },
  {
    id: "halfmoon-logo-tee",
    name: "Halfmoon Logo Tee",
    title: "Halfmoon Logo Tee: short-sleeve T-shirt in deep teal with a pale mint half-moon chest emblem",
    tryOnTitle: "Teal logo T-shirt",
    price: "$34",
    blurb: "Deep teal tee with our half-moon emblem on the chest.",
    hemY: BODY.hemY,
    logo: HALFMOON_EMBLEM,
    stripes: null,
    baseColor: "#0f5b5e",
  },
  {
    id: "orchard-check-top",
    name: "Orchard Check Top",
    title: "Orchard Check Top: short-sleeve top in pale sage with a green check and a five-button front placket",
    tryOnTitle: "Green gingham T-shirt",
    price: "$46",
    blurb: "A pale sage check top with five buttons down the front.",
    hemY: BODY.hemY,
    logo: null,
    stripes: null,
    baseColor: "#dfe6d0",
  },
  {
    id: "fern-print-top",
    name: "Fern Print Top",
    title: "Fern Print Top: short-sleeve top in plum with an all-over lilac and purple fern print",
    tryOnTitle: "Plum fern print T-shirt",
    price: "$44",
    blurb: "A plum top covered in small lilac fern sprigs.",
    hemY: BODY.hemY,
    logo: null,
    stripes: null,
    baseColor: "#43244f",
  },
  {
    id: "everyday-ochre-tee",
    name: "Everyday Tee, Ochre",
    title: "Everyday Tee, Ochre: plain short-sleeve T-shirt in ochre yellow",
    tryOnTitle: "Ochre yellow T-shirt",
    price: "$24",
    blurb: "Our plain everyday tee in a deep ochre.",
    hemY: BODY.hemY,
    logo: null,
    stripes: null,
    baseColor: "#c99a2e",
  },
  {
    id: "boxy-block-tee",
    name: "Boxy Block Tee",
    title: "Boxy Block Tee: cropped short-sleeve T-shirt, sky blue on top and off-white below",
    tryOnTitle: "Cropped color-block T-shirt",
    price: "$36",
    blurb: "A cropped, boxy tee split into sky blue and off-white.",
    hemY: BOXY_HEM,
    logo: null,
    stripes: null,
    baseColor: "#7fb4d8",
  },
];

interface Drawing {
  print(p: Painter, product: CatalogProduct): void;
  /** Fabric under the hem line when it differs from the base color. */
  hemFabric?: string;
}

const DRAWINGS: Record<ProductId, Drawing> = {
  "harbor-stripe-tee": {
    print: (p, { hemY, baseColor, stripes }) => drawStripes(p, { color: NAVY, count: stripes ?? 0, hemY, seam: darker(baseColor, 0.8) }),
  },
  "halfmoon-logo-tee": { print: (p) => drawEmblem(p, MINT) },
  "orchard-check-top": {
    print: (p) => drawCheck(p, { light: "#6f8f5a", dark: "#3f5f3d", placket: darker("#3f5f3d", 0.6), button: "#eef2e6" }),
  },
  "fern-print-top": { print: (p) => drawFerns(p, { colors: ["#e7c8ef", "#9b6fb0"], seed: 4 }) },
  "everyday-ochre-tee": { print: () => undefined },
  "boxy-block-tee": {
    print: (p, { hemY }) => drawBlocks(p, { bottom: OFF_WHITE, line: INK, splitY: 620, hemY }),
    hemFabric: OFF_WHITE,
  },
};

export function getProduct(id: string): CatalogProduct {
  const found = PRODUCTS.find((p) => p.id === id);
  if (!found) throw new Error(`Unknown product: ${id}`);
  return found;
}

const cache = new Map<ProductId, readonly Shape[]>();

/** Plain polygons for one garment, base fabric first. All of them lie inside the tee outline. */
export function productShapes(id: string): Shape[] {
  const product = getProduct(id);
  let shapes = cache.get(product.id);
  if (!shapes) {
    shapes = drawProduct(product);
    cache.set(product.id, shapes);
  }
  return [...shapes];
}

/** Draws a garment from its description. Hand it a changed description to draw a fib. */
export function drawProduct(product: CatalogProduct): Shape[] {
  const drawing = DRAWINGS[product.id];
  const p = garmentPainter(silhouette(product.hemY));
  p.fillAll(product.baseColor);
  drawing.print(p, product);
  drawTrims(p, { seam: darker(product.baseColor, 0.7), hem: darker(drawing.hemFabric ?? product.baseColor, 0.8), hemY: product.hemY });
  return p.shapes;
}

export function productSvg(id: string, background?: string): string {
  const { title } = getProduct(id);
  return shapesToSvg(productShapes(id), background === undefined ? { title } : { background, title });
}

/** Transparent outside the garment, like the test shirt. */
export function productRaster(id: string, scale: number): Raster {
  return shapesToRaster(productShapes(id), scale);
}

/** The same garment as cloth to dress someone in. The drawn seams are left out, because a photo brings its own. */
export function productCloth(id: string, scale: number): Raster {
  return shapesToRaster(withoutSeams(productShapes(id)), scale);
}
