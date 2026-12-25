import { capsule, plane, trunk } from "./solids.mjs";
const clamp = (t) => Math.min(1, Math.max(0, t)), smooth = (t) => ((t = clamp(t)), t * t * t * (t * (t * 6 - 15) + 10));

/** The middle of the sleeve: in the flat cut it runs through (24.6, -13.6), on a body it sits closer in. */
const ARM = { x: 19.6, y: -13.2, turn: 0.8, in: 5, up: 0.4 };
/** The angle on a quarter ellipse after a share `u` of its length. */
const along = (a, b, u) => { const n = 60, l = [0]; for (let i = 1; i <= n; i++) { const t = ((i - 0.5) / n) * Math.PI / 2; l.push(l[i - 1] + Math.hypot(a * Math.cos(t), b * Math.sin(t))); } const want = u * l[n]; let i = 1; while (i < n && l[i] < want) i++; return ((i - 1 + (want - l[i - 1]) / (l[i] - l[i - 1])) / n) * Math.PI / 2; };
/** The shirt around a body, before gravity: a tube for the trunk and one for each sleeve. */
const around = ({ a = 20.6, b = 11.6 }) => ([x, y, z]) => {
  const s = Math.sign(x) || 1, ax = Math.abs(x), f = Math.sign(z), q = (t) => Math.sqrt(Math.max(0, t));
  const th = along(a, b, Math.min(1, ax / 27)), top = ax < 9.2 ? 0 : (-4.6 * (ax - 9.2)) / 13.3, thin = q(Math.min(1, (top + 0.4 - y) / 13));
  const T = [(a + 0.3) * Math.sin(th), y, f * (b + 0.3) * Math.cos(th) * (0.25 + 0.75 * thin)];
  const c = Math.cos(ARM.turn), n = Math.sin(ARM.turn), dx = ax - 24.6, dy = y + 13.6, u = dx * c - dy * n, v = dx * n + dy * c, h = 9.3 - 0.075 * Math.max(0, u);
  const ph = Math.max(-1, Math.min(1, v / h)) * Math.PI / 2, r = (2 * h) / Math.PI + 0.25, vv = r * Math.sin(ph);
  const A = [ARM.x + c * u + n * vv, ARM.y - n * u + c * vv, f * r * Math.cos(ph)];
  const k = smooth((((ax - 22.5) * 18 + (y + 4.6) * 4.3) / 18.5 + 3) / 6); // which side of the sleeve seam
  return [s * (T[0] + (A[0] - T[0]) * k), T[1] + (A[1] - T[1]) * k, f === 0 ? 0 : T[2] + (A[2] - T[2]) * k];
};
/** Someone who is not drawn. `g` grows from 0 to 1, so the body slips into a flat shirt. */
export function body(g, { a = 20.6, b = 11.6, arm = 1, low = 0 } = {}) {
  const k = 0.12 + 0.88 * g, out = [];
  const D = (x) => b * x * k, W = (x) => a * x * (0.86 + 0.14 * g);
  out.push(trunk([[-7, W(0.8), D(0.62)], [-13, W(0.87), D(0.85)], [-22, W(0.95), D(0.99)], [-30, W(0.99), D(1)], [-90, W(1), D(1)]], { pad: 0 }));
  out.push(capsule([0, -4, -0.6], [0, 9, 0.4], 6.4 * (0.3 + 0.7 * g), 6 * (0.3 + 0.7 * g)));
  for (const s of [-1, 1]) {
    out.push(capsule([s * 4, -4.8, -0.6], [s * 17.4, -9.2, -0.6], 4.2 * k + 0.2, 5.2 * k + 0.2));
    // The arms lie the way the sleeves are cut.
    const c = Math.cos(ARM.turn + low), n = Math.sin(ARM.turn + low), at = (u) => [s * (ARM.x + c * u), ARM.y - n * u, -0.2];
    out.push(capsule(at(-2.5), at(17), 5.5 * arm * k, 4.85 * arm * k));
  }
  return out;
}
/** A wooden hanger. */
export function hanger(x, y, z, tilt, move) {
  const c = Math.cos(tilt), s = Math.sin(tilt), at = (px, py, pz) => [x + px * c - py * s, y + px * s + py * c, z + pz], more = { move, grip: 0.9 };
  const out = [];
  for (const m of [-1, 1]) { out.push(capsule(at(0, -1.7, -0.5), at(m * 9, -2.5, -0.3), 1, 1.1, more)); out.push(capsule(at(m * 9, -2.5, -0.3), at(m * 21.3, -7, 0.9), 1.1, 1.9, more)); }
  return out;
}
const moving = (path) => (t, dt) => { const [x, y, z, r] = path(t), [a, b, c] = path(t - dt); return hanger(x, y, z, r, [x - a, y - b, z - c]); };

const worn = (shape) => ({ start: around(shape), seams: () => (x, y) => [x, -0.6, y + 0.25], hold: 0.2, settle: 190, record: 1, tidy: true, bend: 2.2e-4, drag: (t) => (t < -2.2 ? 300 : t < -1.4 ? 14 : 2.8), gravity: (t) => smooth((t + 2.6) / 0.8), solids: (t) => body(0.75 + 0.25 * smooth((t + 3.2) / 0.8), shape) });

/** Where the hanger is, as [x, y, z, tilt]. */
export const PATHS = {
  // Comes in from above, stops hard and swings.
  drop: (t) => { const u = clamp(t / 0.62), y = 128 * (1 - u) ** 2.6 - 7 * Math.sin(clamp((t - 0.5) / 1.5) * Math.PI * 2) * Math.exp(-Math.max(0, t - 0.5) * 3.4), s = Math.max(0, t - 0.25); return [Math.sin(s * 3.1) * 4.6 * Math.exp(-s * 0.85), y, Math.sin(s * 3.3 + 0.6) * 6.5 * Math.exp(-s * 0.8), Math.sin(s * 3.1 + 0.4) * 0.085 * Math.exp(-s * 0.75)]; },
  // Slides in from the side.
  slide: (t) => { const u = clamp(t / 0.9), s = Math.max(0, t - 0.5); return [115 * (1 - u) ** 3, 0, Math.sin(s * 3.2) * 3 * Math.exp(-s), -0.12 * Math.sin(u * Math.PI) + Math.sin(s * 3.6) * 0.06 * Math.exp(-s * 0.9)]; },
  // Down into the box first, then up and out of it.
  rise: (t) => { const down = smooth((t + 5.2) / 3.4), up = smooth((t - 0.05) / 1.5), s = Math.max(0, t - 1.35); return [Math.sin(s * 3) * 2.2 * Math.exp(-s), -60 * down + 60 * up + 3.2 * Math.sin(s * 5) * Math.exp(-s * 2.4), Math.sin(s * 3 + 0.5) * 3 * Math.exp(-s), Math.sin(s * 3) * 0.04 * Math.exp(-s)]; },
};
/** The same for a hanger that moves. */
const onHanger = (path) => (t) => { const [hx, hy, hz, r] = path(t), c = Math.cos(r), s = Math.sin(r); return (x, y) => [hx + x * c - y * s, hz + (Math.abs(x) / 20) * 0.6, hy + x * s + y * c + 0.15]; };
const box = () => [plane([0, 1, 0], -78, { grip: 0.5 }), ...[-1, 1].flatMap((s) => [side(0, s, 27.5), side(2, s, 16)])];
/** A wall of the box, only below its rim. */
const side = (axis, s, at) => ({ grip: 0.2, touch(x, y, z, o) { o[0] = axis === 0 ? -s : 0; o[1] = 0; o[2] = axis === 2 ? -s : 0; const d = at - s * (axis === 0 ? x : z); o[3] = y < -50 && d > -9 ? d : 9; } });
/** Sleeves have to come in before the shirt fits the box. */
const tuck = (t) => { const g = smooth((t + 5.9) / 0.9) * (1 - smooth((t + 0.2) / 0.4)); return g < 0.01 ? [] : [-1, 1].map((s) => ({ grip: 0.05, touch(x, y, z, o) { o[0] = -s; o[1] = 0; o[2] = 0; const d = 60 - 35 * g - s * x; o[3] = d > -40 ? d : 9; } })); };

export const SCENES = {
  "worn-a": worn({}),
  "worn-b": worn({ a: 21.3, b: 10.4, low: 0.05 }),
  "worn-c": worn({ a: 19.2, b: 13.4, low: 0.04 }),
  "worn-d": worn({ a: 20, b: 13 }),
  "worn-e": worn({ a: 20, b: 11.4, low: 0.07 }),
  hang: { settle: 300, record: 1, drag: () => 2.2, solids: moving(() => [0, 0, 0, 0]), seams: onHanger(() => [0, 0, 0, 0]) },
  drop: { settle: 210, record: 270, every: 2, start: ([x, y, z]) => [x, y + 128, z], drag: (t) => (t < 0 ? 3 : 1.1), solids: moving(PATHS.drop), seams: onHanger(PATHS.drop) },
  slide: { settle: 210, record: 210, every: 2, start: ([x, y, z]) => [x + 115, y, z], drag: (t) => (t < 0 ? 3 : 1.1), solids: moving(PATHS.slide), seams: onHanger(PATHS.slide) },
  rise: { seams: onHanger(PATHS.rise), settle: 420, record: 240, every: 2, drag: (t) => (t < 0 ? 4 : 1.4), solids: (t, dt) => [...moving(PATHS.rise)(t, dt), ...(t < 0.9 ? box() : []), ...tuck(t)] },
};
