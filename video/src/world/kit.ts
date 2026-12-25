import { BufferAttribute, BufferGeometry, DoubleSide, Group, Mesh, MeshStandardMaterial, PlaneGeometry, TorusGeometry, Vector3, type CanvasTexture, type Texture } from "three";
import { spring } from "../lib/ease";
import { FIB } from "./act";
import { Shirt, type Cloth } from "./cloth";
import type { Look } from "./looks";
import { Hanger, matte, Paper, sheet, solid } from "./props";
import { Room, type Studio } from "./studio";

const shots = new Map<string, CanvasTexture>();
let booth: { room: Room; shirt: Shirt; hanger: Hanger; card: Group } | undefined;
/** A photo of a shirt, taken in the same studio. On a hanger, or worn by somebody who is not drawn. */
export function photo(s: Studio, look: Look, cloth: Cloth, back: string, w = 780, h = 940): CanvasTexture {
  const id = [look.key, cloth, back, w, h].join("|"), hit = shots.get(id); if (hit) return hit;
  if (!booth) { const room = new Room(back, s.env), shirt = new Shirt(look), hanger = new Hanger(s.env); room.scene.add(shirt, hanger); booth = { room, shirt, hanger, card: new Group() }; }
  const { room, shirt, hanger } = booth; room.wall.material.color.set(back); shirt.wear(look); shirt.pose(cloth); hanger.visible = !cloth.startsWith("worn");
  shirt.position.y = hanger.position.y = 31.5; room.cam = { x: 0, y: 0, zoom: cloth.startsWith("worn") ? 1.12 * Math.min(1, w / h / 0.83) : 1.2, yaw: 0, pitch: 0 };
  const t = s.photo(room, w, h, 56); shots.set(id, t); return t;
}
export interface Page { shop: CanvasTexture; next?: CanvasTexture; slide?: number; title: string; press?: number; done?: boolean; note?: string; noteOn?: number }
/** A plain product page of any online shop. */
export function page(paper: Paper, q: Page) {
  const slide = q.slide ?? 0, press = q.press ?? 0, on = q.noteOn ?? 0;
  paper.paint([slide.toFixed(3), press.toFixed(2), q.done, q.title, on.toFixed(2), q.shop.id, q.next?.id].join(), (g) => {
    const W = paper.w; g.fillStyle = "#fff"; g.fillRect(0, 0, W, paper.h);
    g.fillStyle = "#18225a"; g.font = "650 46px Gabarito"; g.fillText("Your shop", 46, 108); g.fillRect(W - 104, 76, 56, 7); g.fillRect(W - 104, 94, 56, 7);
    g.save(); g.beginPath(); g.rect(0, 150, W, 940); g.clip(); g.drawImage(q.shop.image as HTMLCanvasElement, -slide * W, 150, W, 940); if (q.next) g.drawImage(q.next.image as HTMLCanvasElement, W - slide * W, 150, W, 940); g.restore();
    if (q.next) for (const i of [0, 1]) { const a = Math.max(0, 1 - Math.abs(slide - i)); g.globalAlpha = 0.35 + 0.65 * a; g.fillStyle = "#18225a"; g.beginPath(); g.roundRect(W / 2 - 40 + i * 44 - a * 10, 1048, 22 + a * 20, 18, 9); g.fill(); g.globalAlpha = 1; }
    g.fillStyle = "#18225a"; g.font = "650 62px Gabarito"; g.fillText(q.title, 46, 1200); g.font = "500 40px Gabarito"; g.fillStyle = "#5a6494"; g.fillText("Cotton. Sizes XS to XXL", 46, 1262);
    const y = 1340 + press * 6, s = 1 - press * 0.03; g.save(); g.translate(W / 2, y + 66); g.scale(s, s); g.fillStyle = q.done ? "#18225a" : "#2f55ee"; g.beginPath(); g.roundRect(-W / 2 + 46, -66, W - 92, 132, 34); g.fill(); g.fillStyle = "#fff"; g.font = "650 54px Gabarito"; g.textAlign = "center"; g.fillText(q.done ? "Ordered" : "Order", 0, 19); g.restore();
    if (q.note && on > 0) { g.globalAlpha = on; g.fillStyle = "#fff"; g.beginPath(); g.roundRect(40, 180, 440, 78, 24); g.fill(); g.fillStyle = "#18225a"; g.font = "650 40px Gabarito"; g.textAlign = "left"; g.fillText(q.note, 66, 233); g.globalAlpha = 1; }
  });
}
/** A printed photo with a white edge. */
export function card(face: Texture, w: number, h: number, edge = 1.2) { const g = new Group(), b = sheet(w + edge * 2, h + edge * 2, 1.4, 0.5, null, "#ffffff"), p = sheet(w, h, 0.7, 0.06, face); p.position.z = 0.5; p.castShadow = false; p.material[0]!.emissive.set("#ffffff"); p.material[0]!.emissiveMap = face; p.material[0]!.emissiveIntensity = 0.1; g.add(b, p); return Object.assign(g, { edge: b.material as MeshStandardMaterial[], face: p }); }
/** A ring around something that is wrong. */
export class Ring extends Mesh<TorusGeometry, MeshStandardMaterial> {
  constructor(r: number, color: string = FIB, thick = 0.42) { super(new TorusGeometry(r, thick, 14, 72), matte(color, 0.55)); this.castShadow = true; this.visible = false; }
  pop(t: number, from: number, p: Vector3, z = 1.6, to = 1e9) { const k = spring(t, from, 1.9, 0.5) * (1 - Math.min(1, Math.max(0, (t - to) / 0.2))); this.visible = k > 0.01; this.position.copy(p); this.position.z += z; this.scale.setScalar(Math.max(0.001, k)); }
}
/** A round pin with a tick or an exclamation mark. */
export function pin(kind: "ok" | "look", r = 5): Group {
  const g = new Group(), p = new Paper(256, 256).paint(kind, (c) => { c.fillStyle = kind === "ok" ? "#0f8a5f" : FIB; c.fillRect(0, 0, 256, 256); c.strokeStyle = c.fillStyle = "#fff"; c.lineCap = c.lineJoin = "round"; c.lineWidth = 30; c.beginPath(); if (kind === "ok") { c.moveTo(74, 134); c.lineTo(112, 172); c.lineTo(184, 92); c.stroke(); } else { c.moveTo(128, 70); c.lineTo(128, 142); c.stroke(); c.beginPath(); c.arc(128, 188, 17, 0, 7); c.fill(); } });
  const f = sheet(r * 2, r * 2, r, 0.7, p.t, kind === "ok" ? "#0f8a5f" : FIB); g.add(f); return g;
}
/** A table that comes up from below. */
export function table(color: string) { const g = new Group(), top = new Mesh(new PlaneGeometry(700, 150), new MeshStandardMaterial({ color, roughness: 1 })), front = new Mesh(new PlaneGeometry(700, 90), new MeshStandardMaterial({ color, roughness: 1 })); top.rotation.x = -Math.PI / 2; top.position.z = 49; front.position.set(0, -45, 58); top.receiveShadow = front.receiveShadow = true; top.scale.y = 1; g.add(top); return g; }
/** A dashed frame where something should be. */
export function gap(size: number, color: string = FIB) { const g = new Group(); const n = 5, l = size / (n * 2 - 1); for (let s = 0; s < 4; s++) for (let i = 0; i < n; i++) { const b = solid(new Mesh(new PlaneGeometry(l * 1.1, l * 0.7), new MeshStandardMaterial({ color, side: DoubleSide }))), a = (s * Math.PI) / 2, x = (i * 2 + 0.5) * l - size / 2; b.position.set(Math.cos(a) * x - Math.sin(a) * (-size / 2), Math.sin(a) * x + Math.cos(a) * (-size / 2), 0); b.rotation.z = a; g.add(b); } return g; }
/** A round patch of a print, with a white edge. `zoom` is how much bigger than on the shirt. */
export function lens(look: Look, r: number, x: number, y: number, zoom: number): Group {
  const p = new Paper(400, 400).paint("x", (c) => { c.fillStyle = look.base; c.fillRect(0, 0, 400, 400); const k = (200 / r) * zoom; c.translate(200 - x * k, 200 - y * k); c.scale(k, k); look.draw?.(c, 0); });
  const g = new Group(), e = sheet(r * 2 + 1.6, r * 2 + 1.6, r + 0.8, 0.6, null), f = sheet(r * 2, r * 2, r, 0.1, p.t, look.base); f.position.z = 0.6; f.castShadow = false; g.add(e, f); return g;
}
/** A round patch with the colors of a shirt. */
export function swatch(colors: string[], r: number): Group {
  const p = new Paper(400, 400).paint("x", (c) => colors.forEach((q, i) => { c.fillStyle = q; c.fillRect(0, (400 * i) / colors.length, 400, 400 / colors.length + 1); }));
  const g = new Group(), e = sheet(r * 2 + 1.6, r * 2 + 1.6, r + 0.8, 0.6, null), f = sheet(r * 2, r * 2, r, 0.1, p.t); f.position.z = 0.6; f.castShadow = false; g.add(e, f); return g;
}
/** A small paper label. The words are drawn by `paint`. */
export function note(w: number, h: number, rows: { text: string; size: number; weight?: number; color?: string }[], back = "#ffffff"): Group {
  const p = new Paper(w * 24, h * 24); p.paint("x", (c) => { c.fillStyle = back; c.fillRect(0, 0, p.w, p.h); c.textAlign = "center"; const all = rows.reduce((a, q) => a + q.size * 1.24, 0); let y = (p.h - all * 2.4) / 2; for (const q of rows) { c.fillStyle = q.color ?? "#18225a"; c.font = `${q.weight ?? 650} ${q.size * 2.4}px Gabarito`; y += q.size * 2.4 * 1.24; c.fillText(q.text, p.w / 2, y - q.size * 2.4 * 0.32); } });
  const g = new Group(); g.add(sheet(w, h, 1.4, 0.5, p.t, back)); return g;
}
/** One stripe as a piece of cloth of its own, cut from where it is on the shirt. */
export function ribbon(shirt: Shirt, y: number, high: number, color: string): Mesh {
  const n = 28, pos: number[] = [], idx: number[] = [], v = new Vector3(), q = new Vector3();
  for (let i = 0; i <= n; i++) for (const s of [-1, 1]) { shirt.spot(-25 + (50 * i) / n, y + (s * high) / 2, v, q); v.addScaledVector(q, 0.8); pos.push(v.x, v.y, v.z); }
  for (let k = 0; k < 2; k++) { const o = pos.slice(); for (let i = 6; i < pos.length - 6; i++) pos[i] = (o[i - 6]! + 2 * o[i]! + o[i + 6]!) / 4; }
  const m = pos.length / 3, mid = new Vector3(); for (let i = 0; i < m; i++) mid.add(v.set(pos[i * 3]!, pos[i * 3 + 1]!, pos[i * 3 + 2]!)); mid.divideScalar(m); for (let i = 0; i < m; i++) { pos[i * 3]! -= mid.x; pos[i * 3 + 1]! -= mid.y; pos[i * 3 + 2]! -= mid.z; }
  for (let i = 0; i < n; i++) idx.push(i * 2, i * 2 + 1, i * 2 + 2, i * 2 + 2, i * 2 + 1, i * 2 + 3);
  const g = new BufferGeometry(); g.setAttribute("position", new BufferAttribute(new Float32Array(pos), 3)); g.setIndex(idx); g.computeVertexNormals();
  const o = solid(new Mesh(g, new MeshStandardMaterial({ color, roughness: 0.9, side: DoubleSide }))); o.userData.home = mid; return o;
}

