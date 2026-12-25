import { BufferAttribute, BufferGeometry, Color, DoubleSide, Group, Mesh, MeshPhysicalMaterial, Vector2, Vector3, type Texture } from "three";
import { shirt } from "../../cloth/pattern.mjs";
import { get } from "../lib/get";
import { FIELD, order, print, weave, type Look, type Way } from "./looks";

type Cut = ReturnType<typeof shirt>;
interface Baked { points: number; frames: number; fps: number; low: number; high: number; data: Uint16Array }
let cut: Cut & { near: number[] } | undefined;
const baked = new Map<string, Baked>();
export const CLOTHS = ["hang", "drop", "rise", "worn-a", "worn-b", "worn-c", "worn-d", "worn-e"] as const;
export type Cloth = (typeof CLOTHS)[number];

export async function loadCloth(url: (path: string) => string) {
  if (cut) return;
  const c = shirt(), rim = new Set([...c.neck, ...c.hem, ...c.cuffs.flat()].map((k) => c.node[k]!));
  // For each point on an edge, a neighbor inside the cloth.
  const near = c.pos.map(() => -1); const best = c.pos.map(() => 1e9);
  for (const f of c.faces) for (let k = 0; k < 3; k++) for (const o of [1, 2]) { const a = c.node[f[k]!]!, b = c.node[f[(k + o) % 3]!]!; if (rim.has(a) && !rim.has(b)) { const d = Math.hypot(c.pos[a]![0] - c.pos[b]![0], c.pos[a]![1] - c.pos[b]![1]); if (d < best[a]!) { best[a] = d; near[a] = b; } } }
  await Promise.all(CLOTHS.map(async (n) => {
    const [m, d] = await Promise.all([get(url(`cloth/${n}.json`)).then((r) => r.json()), get(url(`cloth/${n}.bin`)).then((r) => r.arrayBuffer())]);
    if (m.points !== c.pos.length) throw new Error(`${n} was baked from another cut. Bake it again.`);
    baked.set(n, { ...m, data: new Uint16Array(d) });
  }));
  cut = { ...c, near };
}

const skin = () => {
  const m = new MeshPhysicalMaterial({ roughness: 0.94, sheen: 0.55, sheenRoughness: 0.55, side: DoubleSide, normalMap: weave("knit"), normalScale: new Vector2(0.35, 0.35) });
  const u = { mapB: { value: null as Texture | null }, orderB: { value: null as Texture | null }, turn: { value: 0 }, soft: { value: 0.05 }, inside: { value: new Color() } };
  m.onBeforeCompile = (s) => {
    Object.assign(s.uniforms, u);
    s.fragmentShader = s.fragmentShader.replace("#include <common>", "#include <common>\nuniform sampler2D mapB, orderB; uniform float turn, soft; uniform vec3 inside;")
      .replace("#include <map_fragment>", `
        vec3 clothA = texture2D(map, vMapUv).rgb;
        if (turn > 0.) { float o = texture2D(orderB, vMapUv).r; clothA = mix(clothA, texture2D(mapB, vMapUv).rgb, smoothstep(o, o + soft, turn * (1. + soft))); }
        diffuseColor.rgb *= gl_FrontFacing ? clothA : inside;`);
  };
  return { m, u };
};
/** Rows of points along an edge: a neckband or a rolled hem. */
class Edge {
  mesh: Mesh<BufferGeometry, MeshPhysicalMaterial>; private pos: BufferAttribute; private e: Float32Array; private rows: [number, number][];
  constructor(private loop: number[], rows: [number, number][], bumps?: Texture) {
    this.rows = rows; const n = loop.length + 1, r = rows.length, g = new BufferGeometry();
    this.pos = new BufferAttribute(new Float32Array(n * r * 3), 3); this.e = new Float32Array(loop.length * 6);
    const uv = new Float32Array(n * r * 2), idx: number[] = [];
    for (let i = 0; i < n; i++) for (let k = 0; k < r; k++) { uv[(i * r + k) * 2] = i / 8; uv[(i * r + k) * 2 + 1] = k / r; if (i < n - 1 && k < r - 1) { const a = i * r + k; idx.push(a, a + r, a + 1, a + 1, a + r, a + r + 1); } }
    g.setAttribute("position", this.pos); g.setAttribute("uv", new BufferAttribute(uv, 2)); g.setIndex(idx);
    this.mesh = new Mesh(g, new MeshPhysicalMaterial({ roughness: 0.94, sheen: 0.55, sheenRoughness: 0.55, side: DoubleSide, normalMap: bumps ?? null, normalScale: new Vector2(0.5, 0.5) }));
    this.mesh.castShadow = this.mesh.receiveShadow = true; this.mesh.frustumCulled = false;
  }
  update(p: Float32Array, nrm: Float32Array) {
    const c = cut!, m = this.loop.length, P = (i: number) => c.node[this.loop[(i + m) % m]!]! * 3;
    for (let i = 0; i < m; i++) {
      const a = P(i), b = P(i - 1), d = P(i + 1), q = c.near[a / 3]! * 3;
      const t = [p[d]! - p[b]!, p[d + 1]! - p[b + 1]!, p[d + 2]! - p[b + 2]!], tl = Math.hypot(...t) || 1, o = [p[a]! - p[q]!, p[a + 1]! - p[q + 1]!, p[a + 2]! - p[q + 2]!];
      const dot = (o[0]! * t[0]! + o[1]! * t[1]! + o[2]! * t[2]!) / tl / tl; const v = o.map((x, k) => x - t[k]! * dot), vl = Math.hypot(...v) || 1;
      for (let k = 0; k < 3; k++) { this.e[i * 6 + k] = v[k]! / vl; this.e[i * 6 + 3 + k] = nrm[a + k]!; }
    }
    for (let s = 0; s < 4; s++) { const old = this.e.slice(); for (let i = 0; i < m; i++) for (const o of [0, 3]) { let l = 0; for (let k = 0; k < 3; k++) { const x = old[i * 6 + o + k]! * 2 + old[((i + 1) % m) * 6 + o + k]! + old[((i + m - 1) % m) * 6 + o + k]!; this.e[i * 6 + o + k] = x; l += x * x; } l = Math.sqrt(l) || 1; for (let k = 0; k < 3; k++) this.e[i * 6 + o + k]! /= l; } }
    const out = this.pos.array as Float32Array, r = this.rows.length;
    for (let i = 0; i <= m; i++) { const j = i % m, a = P(j); this.rows.forEach(([x, y], k) => { for (let d = 0; d < 3; d++) out[(i * r + k) * 3 + d] = p[a + d]! + this.e[j * 6 + d]! * x + this.e[j * 6 + 3 + d]! * y; }); }
    this.pos.needsUpdate = true; this.mesh.geometry.computeVertexNormals();
    // The first and the last row of points are the same place.
    const N = this.mesh.geometry.attributes.normal!.array as Float32Array, end = m * r * 3; for (let k = 0; k < r * 3; k++) { const v = (N[k]! + N[end + k]!) / 2; N[k] = v; N[end + k] = v; }
  }
}

export class Shirt extends Group {
  private body: Mesh<BufferGeometry, MeshPhysicalMaterial[]>; private skins = [skin(), skin()];
  private p: Float32Array; private n: Float32Array; private posed = ""; private edges: Edge[]; private worn = "";
  constructor(look: Look) {
    super();
    const c = cut!, g = new BufferGeometry(), k = c.uv.length, uv = new Float32Array(k * 2), front: number[] = [], back: number[] = [];
    c.uv.forEach(([x, y], i) => { uv[i * 2] = (x + FIELD.x) / FIELD.w; uv[i * 2 + 1] = 1 - (FIELD.y - y) / FIELD.h; });
    for (const f of c.faces) (c.side[f[0]] === 0 ? front : back).push(...f);
    g.setAttribute("position", new BufferAttribute(new Float32Array(k * 3), 3)); g.setAttribute("normal", new BufferAttribute(new Float32Array(k * 3), 3)); g.setAttribute("uv", new BufferAttribute(uv, 2));
    g.setIndex([...front, ...back]); g.addGroup(0, front.length, 0); g.addGroup(front.length, back.length, 1);
    this.p = new Float32Array(c.pos.length * 3); this.n = new Float32Array(c.pos.length * 3);
    this.body = new Mesh(g, this.skins.map((s) => s.m));
    this.body.castShadow = this.body.receiveShadow = true; this.body.frustumCulled = false;
    const knit = weave("knit"); knit.repeat.set(FIELD.w / 7, FIELD.h / 7);
    const roll: [number, number][] = [0, 1, 2, 3, 4, 5, 6].map((i) => [Math.cos((i / 6) * Math.PI * 2) * 0.2 - 0.1, Math.sin((i / 6) * Math.PI * 2) * 0.24]);
    this.edges = [new Edge(c.neck, [[-0.45, 0.02], [-0.3, 0.26], [0.7, 0.42], [1.75, 0.34], [2.05, 0.1], [2.0, -0.16], [0.6, -0.3]], weave("rib")), new Edge(c.hem, roll), new Edge(c.cuffs[0], roll), new Edge(c.cuffs[1], roll)];
    this.add(this.body, ...this.edges.map((e) => e.mesh));
    this.wear(look); this.pose("hang");
  }
  /** Puts a print on. With `next`, `turn` goes from the first to the second one. */
  wear(a: Look, b?: Look, turn = 0, way: Way = "down", soft = 0.05) {
    const id = `${a.key}>${b?.key}>${way}`, bands = new Color(a.band).lerp(new Color(b?.band ?? a.band), way === "down" ? Math.min(1, turn * 6) : Math.min(1, Math.max(0, turn * 1.4 - 0.2)));
    this.skins.forEach((s, i) => { s.u.turn.value = b ? turn : 0; s.u.soft.value = soft; });
    this.edges[0]!.mesh.material.color.copy(bands);
    const rim = new Color(a.base).lerp(new Color(b?.base ?? a.base), Math.min(1, Math.max(0, turn * 6 - 5))); for (const e of this.edges.slice(1)) e.mesh.material.color.copy(rim);
    if (id === this.worn) return; this.worn = id;
    this.skins.forEach((s, i) => { s.m.map = print(a, i as 0 | 1); s.u.mapB.value = b ? print(b, i as 0 | 1) : null; s.u.orderB.value = order(way); s.u.inside.value.set(b?.inside ?? a.inside ?? a.base).multiplyScalar(0.8); s.m.sheenColor.set(a.base).lerp(new Color("#ffffff"), 0.4); });
  }
  band(color: string) { this.edges[0]!.mesh.material.color.set(color); }
  /** Takes a shape from a baked file. `second` is the time in that file. */
  pose(name: Cloth, second = 0) {
    const b = baked.get(name)!, f = Math.min(b.frames - 1, Math.max(0, second * b.fps)), id = `${name}:${f.toFixed(3)}`;
    if (id === this.posed) return this; this.posed = id;
    const c = cut!, i = Math.floor(f), j = Math.min(b.frames - 1, i + 1), t = f - i, k = (b.high - b.low) / 65535, m = b.points * 3, { p, n } = this;
    for (let a = 0; a < m; a++) p[a] = b.low + (b.data[i * m + a]! * (1 - t) + b.data[j * m + a]! * t) * k;
    n.fill(0);
    for (const [q, r, s] of c.faces) {
      const A = c.node[q]! * 3, B = c.node[r]! * 3, C = c.node[s]! * 3, ux = p[B]! - p[A]!, uy = p[B + 1]! - p[A + 1]!, uz = p[B + 2]! - p[A + 2]!, vx = p[C]! - p[A]!, vy = p[C + 1]! - p[A + 1]!, vz = p[C + 2]! - p[A + 2]!;
      const x = uy * vz - uz * vy, y = uz * vx - ux * vz, z = ux * vy - uy * vx; for (const o of [A, B, C]) { n[o]! += x; n[o + 1]! += y; n[o + 2]! += z; }
    }
    for (let a = 0; a < m; a += 3) { const l = Math.hypot(n[a]!, n[a + 1]!, n[a + 2]!) || 1; n[a]! /= l; n[a + 1]! /= l; n[a + 2]! /= l; }
    const P = this.body.geometry.attributes.position!, N = this.body.geometry.attributes.normal!, pa = P.array as Float32Array, na = N.array as Float32Array;
    c.node.forEach((v, q) => { for (let d = 0; d < 3; d++) { pa[q * 3 + d] = p[v * 3 + d]!; na[q * 3 + d] = n[v * 3 + d]!; } });
    P.needsUpdate = N.needsUpdate = true;
    for (const e of this.edges) e.update(p, n);
    return this;
  }
  /** Where a spot of the front print is now. x and y as in a Look. */
  spot(x: number, y: number, out = new Vector3(), normal?: Vector3) {
    const c = cut!; let best = 0, d = 1e9;
    for (let i = 0; i < c.uv.length; i++) if (c.side[i] === 0) { const e = (c.uv[i]![0] - x) ** 2 + (c.uv[i]![1] + y) ** 2; if (e < d) { d = e; best = c.node[i]!; } }
    normal?.set(this.n[best * 3]!, this.n[best * 3 + 1]!, this.n[best * 3 + 2]!);
    return out.set(this.p[best * 3]!, this.p[best * 3 + 1]!, this.p[best * 3 + 2]!);
  }
}
