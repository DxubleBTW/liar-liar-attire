import { BufferAttribute, BufferGeometry, CanvasTexture, CircleGeometry, DoubleSide, Group, Mesh, MeshPhysicalMaterial, MeshStandardMaterial, RepeatWrapping, SRGBColorSpace, Vector3 } from "three";
import { random } from "../lib/ease";
import type { Scenes } from "../World";
import { stand } from "../world/act";
import { Shirt } from "../world/cloth";
import { canvas, plain } from "../world/looks";
import { bar, buttons, Hanger, place, solid } from "../world/props";
import { Room, type Studio } from "../world/studio";
import { as, Word } from "../world/words";

const BARK = "#b9773f", DARK = "#8a5226", LIGHT = "#d79a5e";
const paint = (c: HTMLCanvasElement) => { const t = new CanvasTexture(c); t.colorSpace = SRGBColorSpace; t.anisotropy = 12; return t; };
/** Wood seen from the side: long lines, and a few knots that push them apart. */
function grain() {
  const c = canvas(2048, 512), g = c.getContext("2d")!, r = random(7), knots = [[380, 150], [1010, 330], [1560, 120], [1290, 430]] as const;
  g.fillStyle = BARK; g.fillRect(0, 0, c.width, c.height);
  for (let i = 0; i < 74; i++) {
    const y = (i / 74) * 512 + (r() - 0.5) * 5; g.strokeStyle = r() > 0.42 ? DARK : LIGHT; g.globalAlpha = 0.3 + r() * 0.5; g.lineWidth = 1.4 + r() * 3.6; g.beginPath();
    for (let x = 0; x <= 2048; x += 16) { let q = y + Math.sin(x / 210 + i * 0.3) * 4; for (const [kx, ky] of knots) q += Math.sign(y - ky || 1) * 26 * Math.exp(-(((x - kx) / 80) ** 2) - ((y - ky) / 60) ** 2); if (x) g.lineTo(x, q); else g.moveTo(x, q); }
    g.stroke();
  }
  for (const [x, y] of knots) for (let k = 4; k > 0; k--) { g.globalAlpha = 0.85; g.fillStyle = k % 2 ? DARK : BARK; g.beginPath(); g.ellipse(x, y, k * 8.5, k * 5, 0, 0, 7); g.fill(); }
  const t = paint(c); t.wrapS = t.wrapT = RepeatWrapping; return t;
}
/** The sawn end, with its rings. */
function rings() {
  const c = canvas(512, 512), g = c.getContext("2d")!; g.fillStyle = "#e9b77e"; g.fillRect(0, 0, 512, 512); g.strokeStyle = "#a9682f";
  for (let k = 1; k < 8; k++) { g.lineWidth = 9 - k * 0.5; g.beginPath(); for (let a = 0; a <= 64; a++) { const q = (a / 64) * Math.PI * 2, l = k * 31 + Math.sin(q * 3 + k) * 4; g.lineTo(270 + Math.cos(q) * l, 248 + Math.sin(q) * l); } g.closePath(); g.stroke(); }
  g.lineWidth = 40; g.strokeStyle = DARK; g.beginPath(); g.arc(256, 256, 250, 0, 7); g.stroke(); return paint(c);
}
/** A round piece of wood along points. */
function branch(points: Vector3[], thick: (t: number) => number, m: MeshPhysicalMaterial, steps = 120, sides = 36) {
  const g = bar(points, thick, steps, sides), uv: number[] = [];
  for (let i = 0; i <= steps; i++) for (let k = 0; k <= sides; k++) uv.push(i / steps, k / sides);
  g.setAttribute("uv", new BufferAttribute(new Float32Array(uv), 2)); g.setIndex([...g.index!.array].reverse()); return solid(new Mesh(g, m));
}
/** A leaf that is folded a little along its middle and bends down at its tip. */
function leaf(long: number, wide: number, color: string) {
  const n = 28, k = 8, pos: number[] = [], idx: number[] = [], g = new BufferGeometry();
  for (let i = 0; i <= n; i++) for (let j = 0; j <= k; j++) { const t = i / n, s = (j / k) * 2 - 1, w = wide * Math.sin(Math.PI * t ** 0.8) ** 0.85; pos.push(t * long, s * w, Math.abs(s) * w * 0.38 - t * t * long * 0.16); if (i < n && j < k) { const q = i * (k + 1) + j; idx.push(q, q + k + 1, q + 1, q + 1, q + k + 1, q + k + 2); } }
  g.setAttribute("position", new BufferAttribute(new Float32Array(pos), 3)); g.setIndex(idx); g.computeVertexNormals();
  return solid(new Mesh(g, new MeshStandardMaterial({ color, roughness: 0.55, side: DoubleSide })));
}

/** The picture for the video page: a shirt that lied, so its nose grew into a branch. It is not in the film. */
export const thumb = (s: Studio): Scenes => {
  const room = new Room("#2646dc", s.env), g = new Group(), shirt = new Shirt(plain("#fbf6ec", "#ff4b2e")), eyes = buttons(2, 3), v = new Vector3(), n = new Vector3();
  g.add(shirt, new Hanger(s.env), eyes); g.scale.setScalar(1.42); stand(g, 452, 170); g.rotation.y = 0.06; room.scene.add(g);
  (eyes.material as MeshPhysicalMaterial).color.set("#1c2a63");
  [-7.4, 7.4].forEach((x, i) => { shirt.spot(x, 23, v, n); place(eyes, i, v.clone().addScaledVector(n, 0.3), new Vector3(1, 0, 0), Math.PI / 2); });
  shirt.spot(0, 33, v, n);
  const wood = new MeshPhysicalMaterial({ map: grain(), roughness: 0.72 }), from = v.clone().add(new Vector3(-3, -0.4, -5)), tip = v.clone().add(new Vector3(75, 1.2, 46));
  const on = (q: number, up = 0) => from.clone().lerp(tip, q).add(new Vector3(0, up, 0)), knob = (q: number, at: number, high: number) => high * Math.exp(-(((q - at) / 0.022) ** 2));
  g.add(branch([on(0), on(0.18, 0.5), on(0.36, -0.5), on(0.56, 0.45), on(0.78, -0.45), on(1)], (q) => 4.1 - 2.2 * q + knob(q, 0.3, 0.32) + knob(q, 0.6, 0.36) + knob(q, 0.87, 0.34), wood));
  const end = solid(new Mesh(new CircleGeometry(1.9, 40), new MeshStandardMaterial({ map: rings(), roughness: 0.8 }))), way = tip.clone().sub(on(0.78, -0.45)).normalize();
  end.position.copy(tip).addScaledVector(way, 0.02); end.lookAt(end.position.clone().add(way)); g.add(end);
  // Two twigs with leaves: one at the end, and one that hangs down on the way.
  const twig = (q: number, to: Vector3, leaves: [number, number, number, number, string][]) => {
    const a = on(q), b = a.clone().add(to), mid = a.clone().lerp(b, 0.55).add(new Vector3(-to.y * 0.1, to.x * 0.1, 0)); g.add(branch([a, mid, b], (t) => 0.85 - 0.45 * t, wood, 40, 16));
    for (const [t, turn, long, wide, color] of leaves) { const l = leaf(long, wide, color); l.position.copy(t < 1 ? a.clone().lerp(b, t) : b); l.rotation.set(-0.35, 0.1, turn); g.add(l); }
  };
  twig(0.925, new Vector3(3.4, 6.6, 1.5), [[1, 0.78, 8.6, 2.5, "#2fae62"], [0.66, -0.12, 7, 2.1, "#58c97f"], [0.84, 2.05, 5.4, 1.75, "#1f8a4c"]]);
  twig(0.57, new Vector3(2.6, -7, 1.5), [[1, -0.75, 7.4, 2.2, "#2fae62"], [0.7, -2.2, 5.6, 1.8, "#58c97f"]]);
  const words = new Word(as("title", "#ffffff", { size: 228, line: 0.94 }), "This shirt\nis lying"); words.put(884, 316); words.receiveShadow = false; room.scene.add(words);
  return { ready: () => undefined, draw: (_t, samples) => s.draw(room, { t: 0, samples, seed: 1 }) };
};
