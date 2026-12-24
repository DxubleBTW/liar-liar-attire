import { clamp, seededRandom, type Raster } from "../../src/core/image/raster";
import { BODY } from "../../src/core/shirt/design";
import { expose } from "./camera";
import { figure, type Pose } from "./figure";

export type Random = () => number;
export function pick<T>(random: Random, items: readonly T[]): T {
  return items[Math.floor(random() * items.length)]!;
}

export interface Cloth {
  flat: Raster;
  scale: number;
  hemY: number;
  // Shorten or extend the fabric below this line, retaining the collar and chest.
  stretchFrom?: number;
  sourceHem?: number;
  girth?: number;
}

const smooth = (t: number) => {
  const s = clamp(t, 0, 1);
  return s * s * (3 - 2 * s);
};

function pose(random: Random, level: number, trousers: string): Pose {
  const [width, height] = pick(random, [[832, 1216], [896, 1344], [960, 1440], [1024, 1536]] as const);
  const crop = level === 2 && random() < .46;
  const zoom = height / (crop ? 1650 + random() * 1000 : 3980 + random() * 165);
  const reach = pick(random, [468, 645, 1100, 1300]) + random() * 44;
  return {
    width, height, zoom, trousers,
    cx: width * (.465 + .07 * random()), cy: crop ? height * (.19 + random() * .15) : 621 * zoom,
    build: .88 + .32 * random(), waist: .82 + .22 * random(),
    lean: (random() - .5) * 93, stance: random() * 108,
    skin: pick(random, ["#e6ac86", "#bf7e56", "#895035", "#f1c4a7", "#643c31", "#cc956a"]),
    hair: Math.floor(random() * 4),
    bent: level === 2 && (!crop || random() < .52) ? pick(random, [-1, 1]) : 0, reach,
    backdrop: pick(random, ["#d0d8d4", "#cec4ba", "#b7c3d0", "#c4c1cb", "#ddd6c5"]),
  };
}

export interface Frame {
  image: Raster;
  // Visible surface samples in the garment's coordinate system. Empty fabric
  // where a mark or logo was deleted still contributes a sample.
  x: Float32Array; y: Float32Array; pixel: Uint32Array;
  count: number;
}

export function studio(seed: number, level: number, trousers: string) {
  const random = seededRandom(seed);
  const p = pose(random, level, trousers);
  const { width, height, zoom, cx, cy } = p;
  const { back, front } = figure(p);
  const phase = random() * 6.28;
  const direction = random() > .5 ? -1 : 1;
  const warm = (random() > .5 ? 1 : -1) * [0, .078, .114][level]!;
  const exposure = [1, .945, .76 + .11 * random()][level]!;
  const blur = level === 2 && random() < .68 ? .82 + random() * 1.05 : 0;
  const quality = Math.round([91, 82, 75][level]! + random() * [4, 10, 11][level]!);
  const fold = [.27, .76, 1.1][level]!;
  const conditions = [
    ["studio", "moderate", "hard"][level]!, "jpeg-" + quality,
    ...(level ? ["folds", warm > 0 ? "warm light" : "cool light", "side shadow"] : ["soft light"]),
    ...(level === 2 ? ["dim"] : []), ...(blur ? ["soft focus"] : []),
    ...(p.bent ? ["arm across shirt"] : []), ...(cy + zoom * 3230 > height ? ["crop"] : []),
  ];

  // Precompute the light, weave and inverse displacement once per pose.
  const size = width * height;
  const light = new Float32Array(size);
  const grain = new Float32Array(size);
  const sx = new Float32Array(size);
  const sy = new Float32Array(size);
  const shade = new Float32Array(size);
  const indices = new Uint32Array(size);
  let n = 0;
  const shadowOffset = Math.round(zoom * 22) * width + Math.round(zoom * 8);
  const softness = Math.max(1, Math.round(zoom * 7));
  for (let row = 0; row < height; row++) {
    const y = (row - cy) / zoom;
    const center = p.lean * (1 - smooth((y - 110) / 1140));
    const breadth = 1 + .045 * Math.exp(-(((y - 420) / 215) ** 2))
      + (p.waist - 1) * Math.exp(-(((y - 890) / 298) ** 2)) + .025 * smooth((y - 1030) / 240);
    for (let col = 0; col < width; col++) {
      const i = row * width + col;
      const nx = col / width - .5, ny = row / height - .43;
      const shadow = smooth((direction * nx + ny * .32 + .11) * 4);
      light[i] = exposure * (1.03 - .23 * (nx * nx + ny * ny) - level * .095 * shadow);
      grain[i] = (random() + random() - 1) * (level === 2 ? 6 : 3);
      if (y < 35 || y > 1920) continue;
      const x = ((col - cx) / zoom - center) / (p.build * breadth);
      if (Math.abs(x) > 730) continue;
      const edge = Math.abs(x) / 390;
      const ridge = x * .031 + Math.sin(y * .009 + phase) * 1.3 + phase;
      const pull = (y - Math.abs(x) * .64) * .039 + Math.sin(x * .012) + phase;
      const gather = Math.exp(-(((y - 1020) / 280) ** 2)) * Math.min(1, edge);
      const sleeve = smooth((Math.abs(x) - 355) / 201) * (1 - smooth((y - 490) / 184));
      const drape = Math.sin(x * .011 + phase) * 8 + (1 - edge * edge) * 17;
      sx[i] = 650 + x * (1 + .028 * (edge * edge - 1)) +
        fold * (6.1 * Math.sin(ridge) + gather * 8 * Math.cos(pull));
      sy[i] = y - drape - 85 * sleeve + x * p.lean * .00078 +
        fold * (gather * 10 * Math.sin(pull) + 7 * Math.sin(x * .018 + y * .012));
      shade[i] = .986 - .127 * edge ** 3 + .051 * direction * x / 390 +
        fold * (.079 * Math.cos(ridge) + .129 * gather * Math.cos(pull) + .021 * Math.sin(ridge * 2.1));
      if (front && edge < 1.04) {
        let shadow = 0;
        for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
          const sample = i - shadowOffset + (dy * width + dx) * softness;
          shadow += front.data[4 * sample + 3] ?? 0;
        }
        shade[i]! *= 1 - .22 * shadow / (9 * 255);
      }
      indices[n++] = i;
    }
  }

  function dress(cloth: Cloth): Frame {
    const pixels = back.data.slice();
    const { flat, scale, hemY, girth = 1, stretchFrom = 500, sourceHem = hemY } = cloth;
    const x = new Float32Array(n), y = new Float32Array(n), pixel = new Uint32Array(n);
    let count = 0;
    const stretch = (sourceHem - stretchFrom) / (hemY - stretchFrom);
    for (let j = 0; j < n; j++) {
      const i = indices[j]!, b = i * 4;
      const v = sy[i]!;
      const u = BODY.center + (sx[i]! - BODY.center) / (1 + (girth - 1) * smooth((v - 494) / 239));
      if (v > hemY && v < hemY + 54 && Math.abs(u - BODY.center) < 390 && Math.abs(sx[i]! - BODY.center) < 367) {
        const penumbra = .25 * (1 - (v - hemY) / 54);
        for (let c = 0; c < 3; c++) pixels[b + c]! *= 1 - penumbra;
      }
      if (v > hemY || v < 0) continue;
      const srcY = v > stretchFrom ? stretchFrom + (v - stretchFrom) * stretch : v;
      const tx = u * scale - .5, ty = srcY * scale - .5;
      const ix = Math.floor(tx), iy = Math.floor(ty);
      if (ix < 0 || iy < 0 || ix >= flat.width - 1 || iy >= flat.height - 1) continue;
      const a = (iy * flat.width + ix) * 4, d = a + flat.width * 4;
      const fx = tx - ix, fy = ty - iy;
      const w0 = (1 - fx) * (1 - fy) * flat.data[a + 3]! / 255;
      const w1 = fx * (1 - fy) * flat.data[a + 7]! / 255;
      const w2 = (1 - fx) * fy * flat.data[d + 3]! / 255;
      const w3 = fx * fy * flat.data[d + 7]! / 255;
      const alpha = w0 + w1 + w2 + w3;
      if (!alpha) continue;
      const seam = hemY - v;
      const illumination = shade[i]! * (seam < 5 || (seam > 17 && seam < 21) ? .87 : 1);
      for (let c = 0; c < 3; c++) {
        const ink = flat.data[a + c]! * w0 + flat.data[a + 4 + c]! * w1 +
          flat.data[d + c]! * w2 + flat.data[d + 4 + c]! * w3;
        pixels[b + c] = pixels[b + c]! * (1 - alpha) + ink * illumination + grain[i]! * alpha;
      }
      if (alpha > .65 && (!front || front.data[b + 3]! < 64)) {
        x[count] = u;
        y[count] = srcY;
        pixel[count++] = b;
      }
    }

    for (let i = 0; i < size; i++) {
      const b = 4 * i;
      if (front) {
        const alpha = front.data[b + 3]! / 255;
        if (alpha) for (let c = 0; c < 3; c++) {
          pixels[b + c] = front.data[b + c]! * alpha + pixels[b + c]! * (1 - alpha);
        }
      }
      const value = light[i]!, noise = grain[i]!;
      pixels[b] = pixels[b]! * value * (1 + warm) + noise;
      pixels[b + 1] = pixels[b + 1]! * value + noise;
      pixels[b + 2] = pixels[b + 2]! * value * (1 - warm) + noise;
    }
    return { image: expose(width, height, { pixels, quality, blur }), x, y, pixel, count };
  }
  return { conditions, dress, blur, zoom, area: zoom * zoom * p.build };
}
