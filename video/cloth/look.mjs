// A quick look at a baked shirt, without a browser. node cloth/look.mjs <out.png> <name[:frame]> ...
import { readFileSync } from "node:fs"; import sharp from "sharp"; import { shirt } from "./pattern.mjs";
const s = shirt(), W = 560, H = 620, [, , out, ...names] = process.argv;
const tiles = names.map((n) => {
  const [name, f = "0"] = n.split(":"), m = JSON.parse(readFileSync(`public/cloth/${name}.json`)), b = readFileSync(`public/cloth/${name}.bin`), a = new Uint16Array(b.buffer, b.byteOffset, b.length / 2);
  const fr = Math.min(m.frames - 1, +f), at = (i, k) => m.low + (a[(fr * m.points + i) * 3 + k] / 65535) * (m.high - m.low), P = Array.from({ length: m.points }, (_, i) => [at(i, 0), at(i, 1), at(i, 2)]), nrm = P.map(() => [0, 0, 0]);
  const tri = s.faces.map((c) => c.map((k) => s.node[k]));
  for (const [i, j, k] of tri) { const u = P[j].map((x, q) => x - P[i][q]), v = P[k].map((x, q) => x - P[i][q]), c = [u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]]; for (const q of [i, j, k]) c.forEach((x, r) => (nrm[q][r] += x)); }
  nrm.forEach((v) => { const l = Math.hypot(...v) || 1; v[0] /= l; v[1] /= l; v[2] /= l; });
  const buf = Buffer.alloc(W * H * 3, 236), Z = new Float32Array(W * H).fill(-1e9), K = 6.6, L = [-0.45, 0.62, 0.64];
  s.faces.forEach((c, t) => { const [i, j, k] = tri[t], X = [i, j, k].map((q) => W / 2 + P[q][0] * K), Y = [i, j, k].map((q) => 70 - P[q][1] * K), d = (X[1] - X[0]) * (Y[2] - Y[0]) - (X[2] - X[0]) * (Y[1] - Y[0]); if (!d) return;
    for (let y = Math.max(0, Math.ceil(Math.min(...Y))); y <= Math.min(H - 1, Math.max(...Y)); y++) for (let x = Math.max(0, Math.ceil(Math.min(...X))); x <= Math.min(W - 1, Math.max(...X)); x++) {
      const b1 = ((x - X[0]) * (Y[2] - Y[0]) - (X[2] - X[0]) * (y - Y[0])) / d, b2 = ((X[1] - X[0]) * (y - Y[0]) - (x - X[0]) * (Y[1] - Y[0])) / d, b0 = 1 - b1 - b2; if (b0 < -1e-6 || b1 < -1e-6 || b2 < -1e-6) continue;
      const z = b0 * P[i][2] + b1 * P[j][2] + b2 * P[k][2], o = y * W + x; if (z <= Z[o]) continue; Z[o] = z;
      let n = [0, 1, 2].map((r) => b0 * nrm[i][r] + b1 * nrm[j][r] + b2 * nrm[k][r]); if (n[2] < 0) n = n.map((r) => -r); const l = Math.max(0, n[0] * L[0] + n[1] * L[1] + n[2] * L[2]) / Math.hypot(...n), v = b0 * s.uv[c[0]][1] + b1 * s.uv[c[1]][1] + b2 * s.uv[c[2]][1], dark = ((v + 200) % 5.4) < 2.1 && v < -14;
      const g = 60 + 190 * l; buf[o * 3] = g * (dark ? 0.35 : 1); buf[o * 3 + 1] = g * (dark ? 0.42 : 0.98); buf[o * 3 + 2] = g * (dark ? 0.75 : 0.95); } });
  return buf;
});
const cols = Math.min(4, tiles.length), rows = Math.ceil(tiles.length / cols);
await sharp({ create: { width: cols * W, height: rows * H, channels: 3, background: "#ddd" } }).composite(tiles.map((input, i) => ({ input, raw: { width: W, height: H, channels: 3 }, left: (i % cols) * W, top: Math.floor(i / cols) * H }))).png().toFile(out);
