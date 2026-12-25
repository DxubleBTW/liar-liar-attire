import { CanvasTexture, NoColorSpace, RepeatWrapping, SRGBColorSpace, type Texture } from "three";
import { random } from "../lib/ease";

/** What is printed on a shirt. `draw` works in centimeters: x = 0 is the middle, y = 0 is the shoulder, y goes down. */
export interface Look { key: string; base: string; band: string; inside?: string; draw?: (c: CanvasRenderingContext2D, side: 0 | 1) => void }
export const FIELD = { x: 41, y: 3, w: 82, h: 71 };
export const INK = { cloth: "#f6f3ec", navy: "#1c2a63", grey: "#a9adb8", cobalt: "#2f55ee", coral: "#ff5a3c", teal: "#0e6468", mint: "#bdebd6", green: "#1f8a58", pink: "#ffc2cf" } as const;

const cache = new Map<string, Texture>();
export const canvas = (w: number, h: number) => { const c = document.createElement("canvas"); c.width = w; c.height = h; return c; };

/** The flat cloth of one side, with its seams and stitches. */
export function print(look: Look, side: 0 | 1, k = 27): Texture {
  const id = `${look.key}|${side}|${k}`, hit = cache.get(id); if (hit) return hit;
  const c = canvas(FIELD.w * k, FIELD.h * k), g = c.getContext("2d")!;
  g.fillStyle = look.base; g.fillRect(0, 0, c.width, c.height);
  g.setTransform(k, 0, 0, k, FIELD.x * k, FIELD.y * k);
  g.save(); look.draw?.(g, side); g.restore();
  // Seams and stitches: a dark line with a light one next to it.
  const line = (path: () => void, w: number, color: string, dash: number[] = []) => { g.beginPath(); path(); g.lineWidth = w; g.strokeStyle = color; g.setLineDash(dash); g.stroke(); g.setLineDash([]); };
  for (const s of [-1, 1]) {
    const sleeve = () => { g.moveTo(s * 22.5, 4.4); g.bezierCurveTo(s * 21.2, 10, s * 21.6, 17, s * 26.9, 22.7); };
    line(sleeve, 0.34, "rgba(20,24,50,.2)"); line(() => { g.save(); g.translate(s * 0.3, 0); sleeve(); g.restore(); }, 0.14, "rgba(255,255,255,.28)");
    for (const d of [1.7, 2.1]) line(() => { g.moveTo(s * (38.8 - d * 0.81), 16.6 - d * -0.4 + d * 0.2); g.lineTo(s * (29 - d * 0.81), 30 - d * 0.6); }, 0.12, "rgba(20,24,50,.26)", [0.42, 0.2]);
  }
  for (const d of [62.6, 63.05]) line(() => { g.moveTo(-30, d - 0.8); g.quadraticCurveTo(0, d + 1.1, 30, d - 0.8); }, 0.12, "rgba(20,24,50,.26)", [0.42, 0.2]);
  const t = new CanvasTexture(c); t.colorSpace = SRGBColorSpace; t.anisotropy = 12; cache.set(id, t); return t;
}
/** Forgets pictures that were only needed for one frame. */
export function forget(key: string) { for (const [id, t] of cache) if (id.startsWith(`${key}|`)) { t.dispose(); cache.delete(id); } }

// ------------------------------------------------------------------ products
export const STRIPES = { top: 14.6, low: 59.6, thick: 2.15 };
export const stripeAt = (i: number, n: number) => STRIPES.top + ((STRIPES.low - STRIPES.top) * i) / (n - 1);
/** The striped tee. `lit` is a stripe that shines while it is counted. */
export const striped = (n = 11, band: string = INK.grey, lit?: (i: number) => number, id = ""): Look => ({
  key: `striped-${n}-${band}-${id}`, base: INK.cloth, band,
  draw(c) { for (let i = 0; i < n; i++) { const k = lit?.(i) ?? 0; c.fillStyle = k > 0 ? blend(INK.navy, INK.cobalt, k) : INK.navy; const h = STRIPES.thick; c.fillRect(-41, stripeAt(i, n) - h / 2, 82, h); } },
});
export const blend = (a: string, b: string, t: number) => { const h = (s: string) => [1, 3, 5].map((i) => parseInt(s.slice(i, i + 2), 16)); const [p, q] = [h(a), h(b)]; return `rgb(${p.map((v, i) => Math.round(v + (q[i]! - v) * t)).join(",")})`; };

/** The tee with an emblem: a half moon in the shop. */
export const moon = (full = false, base: string = INK.teal, ink: string = INK.mint): Look => ({
  key: `moon-${full}-${base}`, base, band: base,
  draw(c, side) {
    if (side) return;
    c.fillStyle = ink; c.beginPath();
    if (full) { c.arc(0, 26, 9.4, 0, 7); c.fill(); return; }
    c.arc(0, 26, 9.4, -Math.PI / 2, Math.PI / 2, true); c.closePath(); c.fill();
  },
});
export const check = (wide = 1): Look => ({
  key: `check-${wide}`, base: "#eef3ea", band: INK.green,
  draw(c) { const s = 6.4 * wide; c.fillStyle = "rgba(31,138,88,.42)"; for (let x = -s * 8 - s / 4; x < 42; x += s) c.fillRect(x, -3, s / 2, 72); for (let y = 2; y < 70; y += s) c.fillRect(-41, y, 82, s / 2); c.fillStyle = "rgba(14,84,60,.5)"; for (let x = -s * 8 + s * 0.68; x < 42; x += s) c.fillRect(x, -3, 0.28, 72); for (let y = 2 + s * 0.68 + s / 4; y < 70; y += s) c.fillRect(-41, y, 82, 0.28); },
});
function fern(c: CanvasRenderingContext2D, x: number, y: number, long: number, turn: number, color: string) {
  c.save(); c.translate(x, y); c.rotate(turn); c.fillStyle = c.strokeStyle = color; c.lineCap = "round"; c.lineWidth = 0.32;
  c.beginPath(); c.moveTo(0, long / 2); c.quadraticCurveTo(long * 0.08, 0, 0, -long / 2); c.stroke();
  const n = 9; for (let i = 0; i < n; i++) for (const s of [-1, 1]) { const t = i / n, l = long * 0.34 * Math.sin((t * 0.86 + 0.14) * Math.PI) + 0.5; c.save(); c.translate(long * 0.04 * (1 - (2 * t - 1) ** 2), long * (0.46 - t * 0.92)); c.rotate(s * (0.95 - t * 0.35)); c.beginPath(); c.moveTo(0, 0); c.quadraticCurveTo(l * 0.19, -l * 0.5, 0, -l); c.quadraticCurveTo(-l * 0.19, -l * 0.5, 0, 0); c.fill(); c.restore(); }
  c.restore();
}
/** The fern top. `melt` pulls the leaves out of shape, the way a redrawn print looks. */
export const ferns = (melt = 0): Look => ({
  key: `ferns-${melt}`, base: "#f3efe6", band: "#f3efe6",
  draw(c, side) {
    const r = random(side ? 11 : 5);
    for (let row = 0; row < 8; row++) for (let col = -4; col <= 4; col++) {
      const x = col * 9.6 + (row % 2) * 4.8, y = 7 + row * 8.4, a = (r() - 0.5) * 1.3 + (row % 2 ? 0.5 : -0.4), k = r();
      if (!melt) { fern(c, x, y, 8.6, a, k > 0.5 ? "#1f7a50" : "#3f9f6e"); continue; }
      // The same leaves, but swollen, bent and run together.
      c.save(); c.translate(x + Math.sin(y * 0.4) * 1.6 * melt, y); c.transform(1 + 0.3 * melt, 0.32 * melt * Math.sin(x), 0.5 * melt * Math.sin(y * 0.7), 1, 0, 0); fern(c, 0, 0, 8.6 + melt * 1.4, a + melt * (r() - 0.5) * 2.4, k > 0.5 ? "#2a7f57" : "#4aa377");
      c.fillStyle = "#3f9f6e"; c.globalAlpha = 0.85; for (let i = 0; i < 3; i++) { c.beginPath(); c.ellipse((r() - 0.5) * 7, (r() - 0.5) * 7, 0.5 + r() * 1.5 * melt, 0.4 + r() * 0.9 * melt, r() * 3, 0, 7); c.fill(); }
      c.restore();
    }
  },
});
export const blocks: Look = { key: "blocks", base: INK.pink, band: INK.navy, draw(c) { c.fillStyle = INK.navy; c.fillRect(-41, 44, 82, 30); c.fillStyle = "#f6f3ec"; c.fillRect(-41, 25, 82, 19); } };
export const plain = (base: string = INK.cloth, band = base): Look => ({ key: `plain-${base}-${band}`, base, band });

// ------------------------------------------------------------------ the test shirt
/** Colors and order of the 28 squares are the ones of the real test shirt. */
const ORDER = ["vpsi", "yigv", "gsyi", "vipg", "gyvs", "psgi", "yvpy"].join("");
export const PAINT: Record<string, string> = { i: "#16131c", v: "#5b21e8", s: "#0fa3e8", g: "#0c9a48", y: "#f7c600", p: "#e5178a" };
export const CELL = 5.5, PITCH = 6.85;
export const square = (i: number) => ({ n: i + 1, x: ((i % 4) - 1.5) * PITCH, y: 14.6 + Math.floor(i / 4) * PITCH, color: PAINT[ORDER[i]!]! });
export interface Fib { dx?: number; dy?: number; color?: string; size?: number }
/** The test shirt with the squares that `has` lets through, and with fibs in some of them. */
export const test = (id: string, has: (i: number) => boolean = () => true, fib: (i: number) => Fib = () => ({})): Look => ({
  key: `test-${id}`, base: "#fbfaf6", band: "#fbfaf6",
  draw(c, side) {
    c.fillStyle = "#1b1a2b"; c.fillRect(-41, 59.2, 82, 2.1);
    if (side) return;
    for (let i = 0; i < 28; i++) { if (!has(i)) continue; const s = square(i), f = fib(i); paintSquare(c, s.x + (f.dx ?? 0), s.y + (f.dy ?? 0), CELL * (f.size ?? 1), f.color ?? s.color, s.n); }
  },
});
export function paintSquare(c: CanvasRenderingContext2D, x: number, y: number, size: number, color: string, n: number) {
  if (size < 0.02) return;
  c.fillStyle = color; c.beginPath(); c.roundRect(x - size / 2, y - size / 2, size, size, size * 0.13); c.fill();
  c.fillStyle = color === PAINT.y ? "#16131c" : "#ffffff"; c.font = `700 ${size * 0.62}px Gabarito`; c.textAlign = "center"; c.textBaseline = "alphabetic"; c.fillText(String(n), x, y + size * 0.215);
}

// ------------------------------------------------------------------ how one print turns into the next
export type Way = "strokes" | "down" | "noise" | "out";
/** A grey picture that says when each spot changes: dark first, light last. */
export function order(way: Way): Texture {
  const id = `order-${way}`, hit = cache.get(id); if (hit) return hit;
  const c = canvas(820, 710), g = c.getContext("2d")!, r = random(3);
  if (way === "down" || way === "noise") { const d = g.createLinearGradient(0, 0, 0, 710); d.addColorStop(0, "#000"); d.addColorStop(1, "#fff"); g.fillStyle = d; g.fillRect(0, 0, 820, 710); }
  if (way === "out") { const d = g.createRadialGradient(410, 290, 0, 410, 290, 480); d.addColorStop(0, "#000"); d.addColorStop(1, "#fff"); g.fillStyle = d; g.fillRect(0, 0, 820, 710); }
  if (way === "noise") { const p = g.getImageData(0, 0, 820, 710); for (let y = 0; y < 710; y += 10) for (let x = 0; x < 820; x += 10) { const v = 255 * r(); for (let j = 0; j < 10; j++) for (let i = 0; i < 10; i++) { const o = ((y + j) * 820 + x + i) * 4; p.data[o] = p.data[o + 1] = p.data[o + 2] = v; } } g.putImageData(p, 0, 0); }
  if (way === "strokes") {
    g.fillStyle = "#fff"; g.fillRect(0, 0, 820, 710); g.lineCap = "butt";
    // Wide brush strokes, back and forth. The last ones are drawn first, so an early stroke lies on top.
    const n = 12; for (let i = n - 1; i >= 0; i--) { const y = 20 + (i * 690) / (n - 1), right = i % 2 === 0; for (let h = 0; h < 26; h++) { const off = r() * 60, d = g.createLinearGradient(right ? 0 : 820, 0, right ? 820 : 0, 0), a = (i / n) * 235, b = ((i + 1.15) / n) * 235; d.addColorStop(0, `rgb(${[a, a, a].map((v) => Math.round(v + off * 0.18))})`); d.addColorStop(1, `rgb(${[b, b, b].map((v) => Math.round(v + off * 0.18))})`); g.strokeStyle = d; g.lineWidth = 4.4; g.beginPath(); const yy = y - 40 + h * 3.2; g.moveTo(-10, yy + 6 * Math.sin(i)); g.quadraticCurveTo(410, yy - 16 + 5 * Math.cos(i * 2), 830, yy + 6 * Math.cos(i)); g.stroke(); } }
  }
  const t = new CanvasTexture(c); t.colorSpace = NoColorSpace; cache.set(id, t); return t;
}
/** Little loops of thread, as bumps. */
export function weave(kind: "knit" | "rib" | "canvas" | "paper"): Texture {
  const id = `weave-${kind}`, hit = cache.get(id); if (hit) return hit;
  const n = 512, h = new Float32Array(n * n), r = random(9);
  for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) {
    let v = 0;
    if (kind === "knit") { const w = 32, l = 25.6, u = ((x % w) / w) * 2 - 1, q = ((y + Math.abs(u) * -14 + 1024) % l) / l; v = (1 - Math.abs(Math.abs(u) - 0.5) * 2) ** 0.6 * (0.45 + 0.55 * Math.sin(q * Math.PI)); }
    if (kind === "rib") v = Math.sin((x / n) * Math.PI * 2 * 16) * 0.5 + 0.5 + 0.1 * Math.sin((y / n) * Math.PI * 2 * 24);
    if (kind === "canvas") { const a = Math.floor(x / 16) + Math.floor(y / 16); v = a % 2 ? Math.sin(((x % 16) / 16) * Math.PI) : Math.sin(((y % 16) / 16) * Math.PI); }
    if (kind === "paper") v = r();
    h[y * n + x] = v;
  }
  const c = canvas(n, n), g = c.getContext("2d")!, p = g.createImageData(n, n), k = kind === "paper" ? 0.5 : 2.2;
  for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) { const o = (y * n + x) * 4, a = (h[y * n + ((x + 1) % n)]! - h[y * n + ((x + n - 1) % n)]!) * k, b = (h[((y + 1) % n) * n + x]! - h[((y + n - 1) % n) * n + x]!) * k, l = Math.hypot(a, b, 1); p.data[o] = 127.5 - (a / l) * 127.5; p.data[o + 1] = 127.5 + (b / l) * 127.5; p.data[o + 2] = 127.5 + 127.5 / l; p.data[o + 3] = 255; }
  g.putImageData(p, 0, 0);
  const t = new CanvasTexture(c); t.wrapS = t.wrapT = RepeatWrapping; t.anisotropy = 8; cache.set(id, t); return t;
}
