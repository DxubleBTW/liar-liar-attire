import {
  CanvasTexture, SRGBColorSpace, BufferAttribute, BufferGeometry, CatmullRomCurve3, Color, CylinderGeometry, DoubleSide, ExtrudeGeometry, Group, InstancedMesh, LatheGeometry, Matrix4, Mesh, MeshPhysicalMaterial, MeshStandardMaterial,
  Path, PlaneGeometry, Quaternion, Shape, SphereGeometry, TorusGeometry, Vector2, Vector3, type Material, type Texture,
} from "three";
import { RoundedBoxGeometry } from "three/examples/jsm/geometries/RoundedBoxGeometry.js";
import { canvas, weave } from "./looks";

const V = (x: number, y: number, z = 0) => new Vector3(x, y, z);
const solid = <T extends Mesh>(m: T) => { m.castShadow = m.receiveShadow = true; return m; };
export const matte = (color: string, rough = 0.8) => new MeshStandardMaterial({ color, roughness: rough });
export const gloss = (color: string, env: Texture, shine = 0.6) => new MeshPhysicalMaterial({ color, roughness: 0.32, envMap: env, envMapIntensity: shine, clearcoat: 0.4, clearcoatRoughness: 0.3 });

/** A round bar along points, with a thickness that can change. */
export function bar(points: Vector3[], thick: (t: number) => number, steps = 60, sides = 14): BufferGeometry {
  const c = new CatmullRomCurve3(points, false, "centripetal"), f = c.computeFrenetFrames(steps, false), pos: number[] = [], nor: number[] = [], idx: number[] = [], p = V(0, 0), n = V(0, 0);
  for (let i = 0; i <= steps; i++) { c.getPointAt(i / steps, p); const r = thick(i / steps); for (let k = 0; k <= sides; k++) { const a = (k / sides) * Math.PI * 2; n.copy(f.normals[i]!).multiplyScalar(Math.cos(a)).addScaledVector(f.binormals[i]!, Math.sin(a)); pos.push(p.x + n.x * r, p.y + n.y * r, p.z + n.z * r); nor.push(n.x, n.y, n.z); if (i < steps && k < sides) { const q = i * (sides + 1) + k; idx.push(q, q + sides + 1, q + 1, q + 1, q + sides + 1, q + sides + 2); } } }
  const g = new BufferGeometry(); g.setAttribute("position", new BufferAttribute(new Float32Array(pos), 3)); g.setAttribute("normal", new BufferAttribute(new Float32Array(nor), 3)); g.setIndex(idx); return g;
}
/** The hanger that the cloth was baked on, with a cord that goes up out of the picture. */
export class Hanger extends Group {
  cord: Mesh;
  constructor(env: Texture) {
    super();
    const m = new MeshPhysicalMaterial({ color: "#d3a274", roughness: 0.45, envMap: env, envMapIntensity: 0.35, clearcoat: 0.3 });
    for (const s of [-1, 1]) { this.add(solid(new Mesh(bar([V(0, -1.5, -0.5), V(s * 4.5, -1.75, -0.45), V(s * 9, -2.5, -0.3), V(s * 15.5, -4.7, 0.3), V(s * 21.3, -7, 0.9)], (t) => 0.95 + 0.75 * t ** 2, 50, 18), m))); const e = solid(new Mesh(new SphereGeometry(1.7, 20, 14), m)); e.position.set(s * 21.3, -7, 0.9); this.add(e); }
    const steel = new MeshPhysicalMaterial({ color: "#c9ced9", metalness: 1, roughness: 0.22, envMap: env, envMapIntensity: 1.1 });
    this.add(solid(new Mesh(bar([V(0, -1, -0.5), V(0, 2.2, -0.5), V(0.2, 3.8, -0.5), V(2.1, 5.4, -0.5), V(2.6, 7.8, -0.5), V(0.4, 9.7, -0.5), V(-2, 8.6, -0.5), V(-2.4, 7.4, -0.5)], () => 0.27, 70, 10), steel)));
    this.cord = solid(new Mesh(new CylinderGeometry(0.16, 0.16, 200, 8), matte("#ffffff"))); this.cord.position.set(0.4, 109.6, -0.5); this.add(this.cord);
  }
}
/** A shape with round corners. */
export function round(w: number, h: number, r: number): Shape { const s = new Shape(), x = -w / 2, y = -h / 2; s.moveTo(x + r, y); s.lineTo(x + w - r, y); s.absarc(x + w - r, y + r, r, -Math.PI / 2, 0, false); s.lineTo(x + w, y + h - r); s.absarc(x + w - r, y + h - r, r, 0, Math.PI / 2, false); s.lineTo(x + r, y + h); s.absarc(x + r, y + h - r, r, Math.PI / 2, Math.PI, false); s.lineTo(x, y + r); s.absarc(x + r, y + r, r, Math.PI, Math.PI * 1.5, false); return s; }
/** A flat piece with a picture on its front. */
export function sheet(w: number, h: number, r: number, thick: number, face: Texture | null, side = "#ffffff", hole?: { x: number; y: number; r: number }): Mesh<ExtrudeGeometry, MeshStandardMaterial[]> {
  const s = round(w, h, r); if (hole) s.holes.push(new Path().absarc(hole.x, hole.y, hole.r, 0, Math.PI * 2, true) as unknown as Path);
  const g = new ExtrudeGeometry(s, { depth: thick, bevelEnabled: false, curveSegments: 14 }), uv = g.attributes.uv!, p = g.attributes.position!;
  for (let i = 0; i < uv.count; i++) uv.setXY(i, p.getX(i) / w + 0.5, p.getY(i) / h + 0.5);
  const front = new MeshStandardMaterial({ map: face, color: face ? "#ffffff" : side, roughness: 0.75 });
  // The back of an extruded shape comes first in the same group, so it shows the picture too. It is never seen from behind.
  return solid(new Mesh(g, [front, matte(side)])) as Mesh<ExtrudeGeometry, MeshStandardMaterial[]>;
}
/** A canvas that is a picture on something. `paint` runs again only when `key` changes. */
export class Paper {
  c: HTMLCanvasElement; g: CanvasRenderingContext2D; t: CanvasTexture; private key = "";
  constructor(public w: number, public h: number) { this.c = canvas(w, h); this.g = this.c.getContext("2d")!; this.t = new CanvasTexture(this.c); this.t.colorSpace = SRGBColorSpace; this.t.anisotropy = 12; }
  paint(key: string, draw: (g: CanvasRenderingContext2D) => void) { if (key === this.key) return this; this.key = key; this.g.save(); this.g.clearRect(0, 0, this.w, this.h); draw(this.g); this.g.restore(); this.t.needsUpdate = true; return this; }
}
export class Phone extends Group {
  paper = new Paper(780, 1600);
  constructor(env: Texture, wide = 35) {
    super(); const h = (wide * 1600) / 780, body = solid(new Mesh(new RoundedBoxGeometry(wide + 2, h + 2, 2.4, 8, 3.6), gloss("#1a2150", env, 0.5)));
    this.add(body); const s = sheet(wide, h, 3, 0.05, this.paper.t); s.position.z = 1.2; s.material[0]!.roughness = 0.5; s.material[0]!.emissive = new Color("#ffffff"); s.material[0]!.emissiveMap = this.paper.t; s.material[0]!.emissiveIntensity = 0.12; s.castShadow = false; this.add(s);
  }
}
/** A cardboard box with four flaps. `open` goes from 0 to 1. */
export class Carton extends Group {
  private flaps: Group[] = [];
  constructor(w = 66, private h = 34, d = 40) {
    super(); const c = new MeshStandardMaterial({ color: "#d2a172", roughness: 0.95, side: DoubleSide, normalMap: weave("paper") }), dark = new MeshStandardMaterial({ color: "#c08f60", roughness: 0.95, side: DoubleSide }); (c.normalMap!).repeat.set(1, 1); c.normalScale = new Vector2(0.12, 0.12);
    const wall = (a: number, b: number, x: number, y: number, z: number, ry: number, m: Material = c) => { const q = solid(new Mesh(new RoundedBoxGeometry(a, b, 0.7, 2, 0.2), m)); q.position.set(x, y, z); q.rotation.y = ry; this.add(q); return q; };
    wall(w, h, 0, h / 2, d / 2, 0); wall(w, h, 0, h / 2, -d / 2, 0, dark); wall(d, h, -w / 2, h / 2, 0, Math.PI / 2, dark); wall(d, h, w / 2, h / 2, 0, Math.PI / 2, dark);
    const floor = solid(new Mesh(new PlaneGeometry(w, d), dark)); floor.rotation.x = -Math.PI / 2; floor.position.y = 0.4; this.add(floor);
    const flap = (long: number, deep: number, x: number, z: number, ry: number) => { const g = new Group(), q = solid(new Mesh(new RoundedBoxGeometry(long, 0.6, deep, 2, 0.2), c)); q.position.z = deep / 2; g.add(q); g.position.set(x, h, z); g.rotation.order = "YXZ"; g.rotation.y = ry; this.add(g); this.flaps.push(g); };
    flap(d - 0.8, w * 0.3, -w / 2, 0, Math.PI / 2); flap(d - 0.8, w * 0.3, w / 2, 0, -Math.PI / 2); flap(w - 0.4, d / 2, 0, d / 2, Math.PI); flap(w - 0.4, d / 2, 0, -d / 2, 0);
  }
  open(long: number, short: number) { this.flaps.forEach((f, i) => { const o = i < 2 ? short : long; f.position.y = this.h + (i < 2 ? -0.5 : 0.2); f.rotation.x = -o * (i < 2 ? 2.35 : i === 2 ? 2.5 : 1.95); }); return this; }
}
/** A paper tag on a string, as on new clothes. It hangs from its hole at (0, 0). */
export class Tag extends Group {
  paper: Paper; string: Mesh;
  constructor(public w: number, public h: number, color = "#ffffff", px = 20, cord = 60) {
    super(); this.paper = new Paper(w * px, h * px); const hole = { x: 0, y: h / 2 - 3.2, r: 1 }, s = sheet(w, h, 2.4, 0.5, this.paper.t, color, hole); s.position.set(0, -(h / 2 - 3.2), -0.25);
    const ring = solid(new Mesh(new TorusGeometry(1.25, 0.32, 10, 30), new MeshStandardMaterial({ color: "#c7ccd8", metalness: 0.5, roughness: 0.35 }))); ring.position.z = 0.3;
    this.string = solid(new Mesh(new CylinderGeometry(0.17, 0.17, cord, 8), matte("#ffffff"))); this.string.position.set(0, cord / 2, 0.1); this.add(s, ring, this.string);
  }
}
/** Sewing buttons, many at once. */
export function buttons(n: number, r = 2.1): InstancedMesh {
  const p = [[0, 0.32], [0.62, 0.32], [0.7, 0.5], [0.86, 0.62], [0.97, 0.52], [1, 0.3], [0.96, 0.08], [0.84, 0], [0, 0]].map(([x, y]) => new Vector2(x! * r, y! * r)).reverse();
  const m = new MeshPhysicalMaterial({ roughness: 0.35, clearcoat: 0.5, clearcoatRoughness: 0.35 });
  m.onBeforeCompile = (s) => { // four holes
    s.vertexShader = s.vertexShader.replace("#include <common>", "#include <common>\nvarying vec3 own;").replace("#include <begin_vertex>", "#include <begin_vertex>\nown = position;");
    s.fragmentShader = s.fragmentShader.replace("#include <common>", "#include <common>\nvarying vec3 own;").replace("#include <color_fragment>", `#include <color_fragment>\n{ vec2 q = abs(own.xz) - vec2(${(r * 0.23).toFixed(3)}); float d = length(q); diffuseColor.rgb *= mix(.22, 1., smoothstep(${(r * 0.1).toFixed(3)}, ${(r * 0.135).toFixed(3)}, d)); }`);
  };
  const b = new InstancedMesh(new LatheGeometry(p, 36), m, n); b.castShadow = b.receiveShadow = true; b.frustumCulled = false; for (let i = 0; i < n; i++) b.setColorAt(i, new Color("#ffffff")); return b;
}
const Q = new Quaternion(), M = new Matrix4(), S = V(1, 1, 1);
export const place = (b: InstancedMesh, i: number, p: Vector3, axis: Vector3, angle: number, size = 1) => { b.setMatrixAt(i, M.compose(p, Q.setFromAxisAngle(axis, angle), S.setScalar(Math.max(0.0001, size)))); };
export { V, solid };
