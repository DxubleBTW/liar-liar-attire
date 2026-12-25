// The cut of the shirt, in centimeters. The top of the shoulder is y = 0 and the middle of the chest is x = 0.
import Delaunator from "delaunator";

const STEP = 0.95;
const lerp = (a, b, t) => a + (b - a) * t;
const curve = (a, b, c, d, n) => Array.from({ length: n + 1 }, (_, i) => { const t = i / n, u = 1 - t; return [0, 1].map((k) => u ** 3 * a[k] + 3 * u * u * t * b[k] + 3 * u * t * t * c[k] + t ** 3 * d[k]); });
const long = (p) => p.slice(1).reduce((s, q, i) => s + Math.hypot(q[0] - p[i][0], q[1] - p[i][1]), 0);
/** The same line with points at even steps. */
function even(p, step = STEP) {
  const all = long(p), n = Math.max(2, Math.round(all / step)), out = [p[0]];
  let i = 1, from = p[0], left = all / n;
  while (out.length < n) {
    const d = Math.hypot(p[i][0] - from[0], p[i][1] - from[1]);
    if (d >= left) { from = [lerp(from[0], p[i][0], left / d), lerp(from[1], p[i][1], left / d)]; out.push(from); left = all / n; } else { left -= d; from = p[i]; i++; }
  }
  return [...out, p.at(-1)];
}

export const CUT = { neck: 9.2, front: 9.5, back: 2.4, shoulder: [22.5, -4.6], cuffTop: [38.8, -16.6], cuffLow: [29, -30], pit: [26.8, -22.6], hem: [27.4, -64.4], deep: -65.6 };

const half = {
  shoulder: even([[CUT.neck, 0], CUT.shoulder]),
  sleeve: even(curve(CUT.shoulder, [27, -6.4], [33, -11.6], CUT.cuffTop, 24)),
  cuff: even([CUT.cuffTop, CUT.cuffLow]),
  under: even(curve(CUT.cuffLow, [27.8, -27.8], [26.6, -25], CUT.pit, 16)),
  side: even([CUT.pit, CUT.hem]),
  hem: even(curve(CUT.hem, [18, -65.4], [8, CUT.deep], [0, CUT.deep], 24)),
};
const neckline = (deep) => even(curve([0, -deep], [5.4, -deep], [CUT.neck, -deep * 0.62], [CUT.neck, 0], 30));

/** One side of the shirt as points and triangles. `sewn` marks the points that both sides share. */
function panel(deep) {
  const ring = [], kind = [];
  const add = (line, name) => line.slice(0, -1).forEach((p) => { ring.push(p); kind.push(name); });
  const right = [[neckline(deep), "neck"], [half.shoulder, "sewn"], [half.sleeve, "sewn"], [half.cuff, "cuff"], [half.under, "sewn"], [half.side, "sewn"], [half.hem, "hem"]];
  right.forEach(([l, n]) => add(l, n));
  const left = right.map(([l, n]) => [l.map(([x, y]) => [-x, y]).reverse(), n]).reverse();
  left.forEach(([l, n]) => add(l, n));
  // The first point of an open edge can also be the end of a seam.
  const seam = new Set([[half.shoulder, half.sleeve], [half.under, half.side]].flat(2).map(([x, y]) => `${x.toFixed(3)},${y.toFixed(3)}`));
  const isSewn = ([x, y]) => seam.has(`${Math.abs(x).toFixed(3)},${y.toFixed(3)}`);
  const inside = (x, y) => { let c = false; for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) { const [a, b] = ring[i], [p, q] = ring[j]; if (b > y !== q > y && x < ((p - a) * (y - b)) / (q - b) + a) c = !c; } return c; };
  const pts = ring.map((p) => p);
  const row = STEP * Math.sqrt(3) / 2;
  for (let r = 0, y = -0.4; y > CUT.deep; y -= row, r++) for (let x = -40 + (r % 2) * STEP / 2; x < 40; x += STEP) {
    if (!inside(x, y)) continue;
    let near = Infinity; for (const [a, b] of ring) near = Math.min(near, (a - x) ** 2 + (b - y) ** 2);
    if (near > (STEP * 0.62) ** 2) pts.push([x, y]);
  }
  const tri = Delaunator.from(pts).triangles, faces = [];
  for (let i = 0; i < tri.length; i += 3) {
    const [a, b, c] = [tri[i], tri[i + 1], tri[i + 2]];
    const mx = (pts[a][0] + pts[b][0] + pts[c][0]) / 3, my = (pts[a][1] + pts[b][1] + pts[c][1]) / 3;
    const area = (pts[b][0] - pts[a][0]) * (pts[c][1] - pts[a][1]) - (pts[c][0] - pts[a][0]) * (pts[b][1] - pts[a][1]);
    if (inside(mx, my) && Math.abs(area) > 0.02) faces.push(area > 0 ? [a, b, c] : [a, c, b]);
  }
  return { pts, faces, ring: ring.map((p, i) => ({ i, kind: kind[i], sewn: isSewn(p) })) };
}

/** Front and back sewn into one shirt. Points on a seam are one point, but keep a place on each side of the cloth (`uv`). */
export function shirt() {
  const front = panel(CUT.front), back = panel(CUT.back);
  const pos = [], uv = [], faces = [], side = [], node = [];
  const key = ([x, y]) => `${x.toFixed(3)},${y.toFixed(3)}`, shared = new Map();
  const sew = (p, z) => {
    const from = uv.length;
    p.pts.forEach((q, i) => {
      const onSeam = i < p.ring.length && p.ring[i].sewn;
      let n;
      if (onSeam && shared.has(key(q))) n = shared.get(key(q));
      else { n = pos.length; pos.push([q[0], q[1], onSeam ? 0 : z]); if (onSeam) shared.set(key(q), n); }
      node.push(n); uv.push(q); side.push(z > 0 ? 0 : 1);
    });
    p.faces.forEach(([a, b, c]) => faces.push(z > 0 ? [from + a, from + b, from + c] : [from + a, from + c, from + b]));
    return from;
  };
  const f0 = sew(front, 0.7), b0 = sew(back, -0.7);
  // Open edges as rows of corners, for the neckband and the rolled hems.
  const edge = (p, from, name, keep = () => true) => { const n = p.ring.length; return p.ring.filter((r) => (r.kind === name || p.ring[(r.i + n - 1) % n].kind === name) && keep(p.pts[r.i])).map((r) => ({ c: from + r.i, q: p.pts[r.i] })); };
  const by = (f) => (a, b) => f(a.q) - f(b.q);
  const loop = (a, b) => [...a, ...b.reverse().filter((e) => !a.some((o) => node[o.c] === node[e.c]))].map((e) => e.c);
  const neck = loop(edge(front, f0, "neck").sort(by((q) => q[0])), edge(back, b0, "neck").sort(by((q) => q[0])));
  const hem = loop(edge(front, f0, "hem").sort(by((q) => q[0])), edge(back, b0, "hem").sort(by((q) => q[0])));
  const cuff = (s) => loop(edge(front, f0, "cuff", (q) => q[0] * s > 0).sort(by((q) => q[1])), edge(back, b0, "cuff", (q) => q[0] * s > 0).sort(by((q) => q[1])));
  return { pos, uv, side, node, faces, neck, hem, cuffs: [cuff(1), cuff(-1)] };
}
if (globalThis.process?.argv?.[1]?.endsWith("pattern.mjs")) { const s = shirt(); console.log({ points: s.pos.length, corners: s.uv.length, faces: s.faces.length, neck: s.neck.length, hem: s.hem.length, cuffs: s.cuffs.map((c) => c.length) }); }
