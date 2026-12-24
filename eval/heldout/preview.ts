import sharp, { type OverlayOptions } from "sharp";
import { heldOutCases } from "./generate";

const path = process.argv[2];
if (!path) throw new Error("Usage: tsx eval/heldout/preview.ts <output.png>");
const width = 208, height = 264, footer = 48;
const layers: OverlayOptions[] = [];
let n = 0;
for (const item of heldOutCases({ seed: 1, scenes: 8 })) {
  const { width: w, height: h, data } = item.image;
  const left = (n % 8)*width, top = Math.floor(n/8)*(height+footer);
  const input = await sharp(data, { raw: { width: w, height: h, channels: 4 } })
    .resize(width-2, height, { fit: "cover" }).png().toBuffer();
  layers.push({ left, top, input });
  const captions = [item.id + " / " + item.designId, item.fibs.map(f => f.kind).join(" + ") || "honest"];
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${footer}">
    ${captions.map((line,i) => `<text x="5" y="${16+i*19}" font-size="${i && line.length>32 ? 9 : 11}" font-family="Arial,sans-serif" fill="${i ? "#ffc485" : "#fff"}">${line}</text>`).join("")}
    </svg>`;
  layers.push({ input: Buffer.from(svg), left, top: top+height });
  n++;
}
await sharp({ create: { width: width*8, height: (height+footer)*6, channels: 3, background: "#17212b" } })
  .composite(layers).png().toFile(path);
console.log(`Wrote ${n} cases to ${path}`);
