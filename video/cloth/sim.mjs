// A small cloth simulator (position based, in centimeters and seconds). It bakes shirts into files that the film plays back.
// node cloth/sim.mjs <name>   writes public/cloth/<name>.bin and .json
import { mkdirSync, writeFileSync } from "node:fs";
import { shirt } from "./pattern.mjs";
import { SCENES } from "./scenes.mjs";

const SUB = 20, FPS = 60, DT = 1 / FPS / SUB, G = -981, THICK = 0.72;
export const S = shirt();
const N = S.pos.length;

function random(seed) { return () => { seed |= 0; seed = (seed + 0x6d2b79f5) | 0; let t = Math.imul(seed ^ (seed >>> 15), 1 | seed); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }
const rnd = random(7);

/** Threads (edges) and bends (the two far corners of neighbors), with their length in the flat cloth. */
function threads() {
  const edges = new Map();
  const flat = (a, b) => Math.hypot(S.uv[a][0] - S.uv[b][0], S.uv[a][1] - S.uv[b][1]);
  for (const f of S.faces) for (let k = 0; k < 3; k++) {
    const [a, b, c] = [f[k], f[(k + 1) % 3], f[(k + 2) % 3]], i = S.node[a], j = S.node[b], key = i < j ? i * N + j : j * N + i;
    const e = edges.get(key);
    if (!e) edges.set(key, { i, j, r: flat(a, b), a, b, c });
    else { e.other = c; e.oa = S.node[a] === e.i ? a : b; e.ob = S.node[a] === e.i ? b : a; }
  }
  // Stitched edges are two layers thick, so they bend less.
  const rim = [...S.neck, ...S.hem, ...S.cuffs.flat()].map((c) => S.uv[c]), stiff = new Float32Array(N);
  S.uv.forEach(([x, y], c) => { let d = 9; for (const [a, b] of rim) d = Math.min(d, Math.hypot(a - x, b - y)); if (d < 2.4) stiff[S.node[c]] = 1; });
  const stretch = [], bend = [];
  for (const e of edges.values()) {
    stretch.push([e.i, e.j, e.r]);
    if (e.other === undefined) continue;
    // Unfold the second triangle next to the first one, so a seam bends like the rest.
    const h = (p, q, r) => { const l = flat(p, q), d1 = flat(p, r), d2 = flat(q, r), x = (d1 * d1 - d2 * d2 + l * l) / (2 * l); return [x, Math.sqrt(Math.max(0, d1 * d1 - x * x))]; };
    const ai = S.node[e.a] === e.i ? [e.a, e.b] : [e.b, e.a], [x1, y1] = h(ai[0], ai[1], e.c), [x2, y2] = h(e.oa, e.ob, e.other);
    bend.push([S.node[e.c], S.node[e.other], Math.hypot(x1 - x2, y1 + y2), stiff[S.node[e.c]] && stiff[S.node[e.other]] ? 0.06 : 1]);
  }
  const mix = (l) => { for (let i = l.length - 1; i > 0; i--) { const j = Math.floor(rnd() * (i + 1)); [l[i], l[j]] = [l[j], l[i]]; } return l; };
  const pack = (l) => ({ n: l.length, a: Int32Array.from(l, (e) => e[0]), b: Int32Array.from(l, (e) => e[1]), r: Float64Array.from(l, (e) => e[2]), k: Float64Array.from(l, (e) => e[3] ?? 1) });
  return { stretch: pack(mix(stretch)), bend: pack(mix(bend)) };
}

export function simulate(scene, onFrame) {
  const p = new Float64Array(N * 3), q = new Float64Array(N * 3), v = new Float64Array(N * 3), rest = new Float64Array(N * 3);
  S.pos.forEach((c, i) => { const s = scene.start ? scene.start(c) : c; for (let k = 0; k < 3; k++) p[i * 3 + k] = s[k] + (k === 2 ? (rnd() - 0.5) * 0.12 : 0); rest.set(c, i * 3); });
  const { stretch, bend } = threads();
  const solve = (c, soft) => {
    const al = soft / (DT * DT);
    for (let e = 0; e < c.n; e++) {
      const i = c.a[e] * 3, j = c.b[e] * 3, x = p[i] - p[j], y = p[i + 1] - p[j + 1], z = p[i + 2] - p[j + 2];
      const l = Math.sqrt(x * x + y * y + z * z); if (l < 1e-9) continue;
      const f = -(l - c.r[e]) / (2 + al * c.k[e]) / l;
      p[i] += x * f; p[i + 1] += y * f; p[i + 2] += z * f; p[j] -= x * f; p[j + 1] -= y * f; p[j + 2] -= z * f;
    }
  };
  // Cloth against cloth, with a grid of small boxes.
  const M = 32768, start = new Int32Array(M + 1), list = new Int32Array(N), box = new Int32Array(N);
  const hash = (x, y, z) => ((Math.imul(x, 92837111) ^ Math.imul(y, 689287499) ^ Math.imul(z, 283923481)) >>> 0) % M;
  const apart = () => {
    start.fill(0);
    for (let i = 0; i < N; i++) { const h = hash(Math.floor(p[i * 3] / THICK), Math.floor(p[i * 3 + 1] / THICK), Math.floor(p[i * 3 + 2] / THICK)); box[i] = h; start[h]++; }
    let sum = 0; for (let i = 0; i < M; i++) { sum += start[i]; start[i] = sum; } start[M] = sum;
    for (let i = N - 1; i >= 0; i--) list[--start[box[i]]] = i;
    for (let i = 0; i < N; i++) {
      const a = i * 3, cx = Math.floor(p[a] / THICK), cy = Math.floor(p[a + 1] / THICK), cz = Math.floor(p[a + 2] / THICK);
      for (let dx = -1; dx <= 1; dx++) for (let dy = -1; dy <= 1; dy++) for (let dz = -1; dz <= 1; dz++) {
        const h = hash(cx + dx, cy + dy, cz + dz);
        for (let s = start[h]; s < start[h + 1]; s++) {
          const j = list[s]; if (j <= i) continue; const b = j * 3;
          const x = p[a] - p[b], y = p[a + 1] - p[b + 1], z = p[a + 2] - p[b + 2], d2 = x * x + y * y + z * z;
          if (d2 >= THICK * THICK || d2 < 1e-12) continue;
          const rx = rest[a] - rest[b], ry = rest[a + 1] - rest[b + 1], rz = rest[a + 2] - rest[b + 2], r2 = rx * rx + ry * ry + rz * rz;
          const want = r2 < THICK * THICK ? Math.sqrt(r2) : THICK; if (d2 >= want * want) continue;
          const d = Math.sqrt(d2), f = (want - d) / d / 2;
          p[a] += x * f; p[a + 1] += y * f; p[a + 2] += z * f; p[b] -= x * f; p[b + 1] -= y * f; p[b + 2] -= z * f;
          // Cloth that touches cloth moves with it a little.
          for (let k = 0; k < 3; k++) { const da = p[a + k] - q[a + k], db = p[b + k] - q[b + k], m = (da - db) * 0.04; p[a + k] -= m; p[b + k] += m; }
        }
      }
    }
  };
  const hit = new Float64Array(4);
  const collide = (solids, grip) => {
    for (let i = 0; i < N; i++) {
      const a = i * 3; let deep = 0, nx = 0, ny = 0, nz = 0, w = null;
      for (const s of solids) { s.touch(p[a], p[a + 1], p[a + 2], hit); const d = hit[3] - (s.pad ?? 0.35); if (d < deep) { deep = d; nx = hit[0]; ny = hit[1]; nz = hit[2]; w = s; } }
      if (!w) continue;
      p[a] -= nx * deep; p[a + 1] -= ny * deep; p[a + 2] -= nz * deep;
      const mv = w.move ?? [0, 0, 0], dx = p[a] - q[a] - mv[0], dy = p[a + 1] - q[a + 1] - mv[1], dz = p[a + 2] - q[a + 2] - mv[2], dn = dx * nx + dy * ny + dz * nz;
      const g = w.grip ?? grip; p[a] -= (dx - dn * nx) * g; p[a + 1] -= (dy - dn * ny) * g; p[a + 2] -= (dz - dn * nz) * g;
    }
  };
  // The shoulder seams stay on the shoulders. Up and down is free.
  const seams = []; S.uv.forEach(([x, y], c) => { const ax = Math.abs(x), on = -4.6 * (ax - 9.2) / 13.3; if (S.side[c] === 0 && ax > 9 && ax < 21.5 && Math.abs(y - on) < 0.02) seams.push([S.node[c] * 3, x, y]); });
  const settle = (place, k) => { for (const [i, x, y] of seams) { const [tx, tz, ty] = place(x, y); p[i] += (tx - p[i]) * k; p[i + 2] += (tz - p[i + 2]) * k; if (ty !== undefined) p[i + 1] += (ty - p[i + 1]) * k; } };
  const total = scene.settle + scene.record;
  for (let f = 0; f < total; f++) {
    for (let s = 0; s < SUB; s++) {
      const t = (f + (s + 1) / SUB - scene.settle) / FPS;
      const solids = scene.solids(t, DT), pull = scene.gravity?.(t) ?? 1, slow = 1 - (scene.drag?.(t) ?? 1.2) * DT;
      for (let i = 0; i < N * 3; i += 3) {
        v[i] *= slow; v[i + 1] = v[i + 1] * slow + G * pull * DT; v[i + 2] *= slow;
        if (scene.wind) { const w = scene.wind(t, p[i], p[i + 1], p[i + 2]); v[i] += w[0] * DT; v[i + 1] += w[1] * DT; v[i + 2] += w[2] * DT; }
        q[i] = p[i]; q[i + 1] = p[i + 1]; q[i + 2] = p[i + 2];
        p[i] += v[i] * DT; p[i + 1] += v[i + 1] * DT; p[i + 2] += v[i + 2] * DT;
      }
      solve(stretch, scene.stretch ?? 4e-8); solve(bend, scene.bend ?? 2.5e-4);
      if (s % 2 === 0 && scene.apart !== false) apart();
      if (scene.seams) settle(scene.seams(t), scene.hold ?? 0.12);
      collide(solids, 0.35);
      for (let i = 0; i < N * 3; i++) { v[i] = (p[i] - q[i]) / DT; if (v[i] > 900) v[i] = 900; else if (v[i] < -900) v[i] = -900; }
    }
    if (f >= scene.settle) onFrame(p, f - scene.settle);
  }
  return p;
}

if (process.argv[1]?.endsWith("sim.mjs")) {
  const name = process.argv[2], scene = SCENES[name];
  if (!scene) throw new Error(`No scene called ${name}. There is: ${Object.keys(SCENES).join(", ")}`);
  mkdirSync("public/cloth", { recursive: true });
  // Neighbors of each point, to iron out the smallest kinks. A point on an edge only follows the edge.
  const near = Array.from({ length: N }, () => new Set()), rim = Array.from({ length: N }, () => new Set());
  for (const f of S.faces) for (let k = 0; k < 3; k++) { const a = S.node[f[k]], b = S.node[f[(k + 1) % 3]]; near[a].add(b); near[b].add(a); }
  for (const l of [S.neck, S.hem, ...S.cuffs]) l.forEach((c, i) => { const a = S.node[c], b = S.node[l[(i + 1) % l.length]]; rim[a].add(b); rim[b].add(a); });
  const iron = (p, times) => {
    for (let n = 0; n < times; n++) for (const w of [0.5, -0.52]) {
      const old = Float64Array.from(p);
      for (let i = 0; i < N; i++) { const by = rim[i].size ? rim[i] : near[i]; for (let k = 0; k < 3; k++) { let m = 0; for (const j of by) m += old[j * 3 + k]; p[i * 3 + k] += (m / by.size - old[i * 3 + k]) * w; } }
    }
    return p;
  };
  // Worn sleeves get smooth, and the tip that hangs from the lowest point of each cuff goes back into its line.
  const sleeve = S.pos.map(([x, y]) => { const ax = Math.abs(x); return y > -30.1 && (y > -22.6 ? ax > 22.5 + ((y + 4.6) / -18) * 4.3 : ax > 27.2) ? 1 : 0; });
  for (let n = 0; n < 4; n++) { const old = sleeve.slice(); for (let i = 0; i < N; i++) { let m = 0; for (const j of near[i]) m += old[j]; sleeve[i] = (old[i] + m / near[i].size) / 2; } }
  const tidy = (p) => {
    for (let n = 0; n < 40; n++) for (const w of [0.5, -0.515]) { const old = Float64Array.from(p); for (let i = 0; i < N; i++) { const by = rim[i].size ? rim[i] : near[i]; for (let k = 0; k < 3; k++) { let m = 0; for (const j of by) m += old[j * 3 + k]; p[i * 3 + k] += (m / by.size - old[i * 3 + k]) * w * sleeve[i]; } } }
    const cuff = new Set(S.cuffs.flat().map((c) => S.node[c])), to = Float64Array.from(p), move = new Float64Array(N * 3);
    for (let n = 0; n < 18; n++) { const old = to.slice(); for (const i of cuff) for (let k = 0; k < 3; k++) { let m = 0; for (const j of rim[i]) m += old[j * 3 + k]; to[i * 3 + k] += (m / rim[i].size - old[i * 3 + k]) * 0.5; } }
    for (const i of cuff) for (let k = 0; k < 3; k++) move[i * 3 + k] = to[i * 3 + k] - p[i * 3 + k];
    for (let n = 0; n < 60; n++) { const old = move.slice(); for (let i = 0; i < N; i++) if (!cuff.has(i) && sleeve[i] > 0.02) for (let k = 0; k < 3; k++) { let m = 0; for (const j of near[i]) m += old[j * 3 + k]; move[i * 3 + k] = (m / near[i].size) * 0.985; } }
    for (let i = 0; i < N * 3; i++) p[i] += move[i]; return p;
  };
  const keep = [], every = scene.every ?? 1, t0 = Date.now();
  simulate(scene, (p, f) => { if (scene.record === 1 || f % every === 0) { const q = iron(Float32Array.from(p), scene.iron ?? 3); keep.push(scene.tidy ? tidy(q) : q); }; });
  let low = Infinity, high = -Infinity; for (const k of keep) for (const x of k) { if (x < low) low = x; if (x > high) high = x; }
  const out = new Uint16Array(keep.length * N * 3); keep.forEach((k, f) => { for (let i = 0; i < N * 3; i++) out[f * N * 3 + i] = Math.round(((k[i] - low) / (high - low)) * 65535); });
  writeFileSync(`public/cloth/${name}.bin`, Buffer.from(out.buffer));
  writeFileSync(`public/cloth/${name}.json`, JSON.stringify({ points: N, frames: keep.length, fps: FPS / every, low, high }));
  console.log(name, `${N} points, ${keep.length} frames, ${(out.byteLength / 1e6).toFixed(1)} MB, ${((Date.now() - t0) / 1000).toFixed(0)} s`);
}
