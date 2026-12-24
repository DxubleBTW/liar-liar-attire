import sharp, { type OverlayOptions } from "sharp";
import { BODY, createDesign, type Rect } from "../../src/core/shirt/design";
import { shapesToRaster, shirtShapes, type Shape } from "../../src/core/shirt/shapes";
import { productCases, shirtCases, type ProductCase, type ShirtCase } from "./generate";

function example(id: "plain" | "striped" | "logo") {
  const base = { plain: "#2c7673", striped: "#f4e5d1", logo: "#763246" }[id];
  const shapes: Shape[] = shirtShapes(createDesign("plain")).map(s => ({
    ...s, fill: s.role === "seam" ? "#aa8e83" : base,
  }));
  let logo: Rect | null = null;
  if (id === "striped") {
    for (let y = 301; y < 1310; y += 101) {
      shapes.push({ kind: "rect", rect: { x: 265, y, w: 770, h: 42 }, fill: "#263e61", role: "mark" });
    }
  }
  if (id === "logo") {
    logo = { x: 721, y: 342, w: 174, h: 156 };
    shapes.push({ kind: "path", role: "mark", fill: "#eab060",
      points: [[721,342],[895,342],[895,423],[866,469],[808,498],[750,469],[721,423]] },
    { kind: "path", role: "mark", fill: base,
      points: [[747,435],[789,369],[812,405],[842,381],[873,435]] });
  }
  const scale = .55;
  return { id, flat: shapesToRaster(shapes, scale), scale, logo, hemY: BODY.hemY };
}

const out = process.argv[2];
if (!out) throw new Error("Usage: tsx eval/final/preview.ts <out.png>");
const garments = (["plain", "striped", "logo"] as const).map(example);
const layers: OverlayOptions[] = [];
const width = 310, height = 436, caption = 45, columns = 4;
let index = 0;
const times: number[] = [];

async function sample(frames: Iterable<ShirtCase | ProductCase>, show: number[][]) {
  let i = 0;
  let start = performance.now();
  for (const item of frames) {
    const ms = performance.now() - start;
    times.push(ms);
    const details = Object.entries(item.truth).filter(([, t]) => t !== "ok").map(([k, t]) => k + "=" + t);
    console.log(item.id, Math.round(ms) + "ms", item.fib ?? "honest", details.join(", "));
    if (show[Math.floor(i / 6)]!.includes(i % 6)) {
      const { image } = item;
      const left = (index % columns) * width, top = Math.floor(index / columns) * (height + caption);
      const photo = await sharp(image.data, { raw: { width: image.width, height: image.height, channels: 4 } })
        .resize(width - 4, height, { fit: "contain", background: "#e9e8e3" }).png().toBuffer();
      const kind = "productId" in item ? item.productId : item.designId;
      const label = `<svg width="${width}" height="${caption}" xmlns="http://www.w3.org/2000/svg">
        <g font-family="sans-serif" font-size="14" fill="#212932">
        <text x="10" y="17">${item.id}   /   ${kind}</text>
        <text x="10" y="35" font-weight="bold">${item.fib ?? "honest"}</text>
        </g></svg>`;
      layers.push({ input: photo, left: left + 2, top }, { input: Buffer.from(label), left, top: top + height });
      index++;
    }
    i++;
    start = performance.now();
  }
}

await sample(shirtCases({ seed: 482, scenes: 3 }), [[0,1,3,4],[0,2,4,5],[0,1,2,5]]);
await sample(productCases({ seed: 124, scenes: 3, garments }), [[0,1,2,3],[0,2,4,5],[0,3,4,5]]);
await sharp({ create: { width: width * columns, height: (height + caption) * 6, channels: 3, background: "#e9e8e3" } })
  .composite(layers).png().toFile(out);
console.log(`${times.length} cases, ${Math.round(times.reduce((a,b) => a + b) / times.length)}ms/case, max ${Math.round(Math.max(...times))}ms`);
