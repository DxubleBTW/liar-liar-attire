import { CylinderGeometry, Group, Mesh, MeshStandardMaterial, PlaneGeometry, Quaternion, SphereGeometry, Vector3 } from "three";
import { clamp, smooth } from "../lib/ease";
import type { Times } from "../lib/time";
import { matte, solid } from "./props";
import { at, Room, type Studio } from "./studio";

/** `ready` fetches what a frame needs before it is drawn. */
export interface Act { room: Room; update: (t: number) => void; ready?: (t: number) => Promise<void> }
export type Make = (s: Studio, T: Times) => Act;
/** The backdrop of each scene. */
export const PAPER = { 1: "#bcd3ff", 2: "#ffb3bf", 3: "#2646dc", 4: "#c5d8ff", 5: "#ffbfc9", 6: "#b9e0d6", 7: "#2646dc", 8: "#bcd3ff", 9: "#ffb3bf", 10: "#2646dc" } as const;
export const FIB = "#ff4b2e", WRONG = "#c9270d", DEEP = "#2242d6", DARK = "#18225a";

/** A new roll of backdrop paper that comes down in front of the old scene. */
export class Roll extends Group {
  constructor(color: string) {
    super(); const p = new Mesh(new PlaneGeometry(420, 260), new MeshStandardMaterial({ color, roughness: 1 })), b = solid(new Mesh(new CylinderGeometry(1.5, 1.5, 420, 20), matte(color, 1)));
    p.castShadow = true; p.position.y = 130; b.rotation.z = Math.PI / 2; b.position.z = -0.6; this.add(p, b); this.visible = false;
  }
  /** `t` seconds before (-) or after (+) the cut to the next scene. */
  fall(t: number, long = 0.5) { this.visible = t > -long; const k = smooth(clamp((t + long) / long) ** 1.25); this.position.set(0, 60 - k * 122, 34); }
}
const UP = new Vector3(0, 1, 0), D = new Vector3(), Q = new Quaternion();
/** A straight line in the room that can grow from its start. */
export class Line extends Mesh<CylinderGeometry, MeshStandardMaterial> {
  constructor(color: string, public thick = 0.32) { super(new CylinderGeometry(1, 1, 1, 10), matte(color, 0.7)); this.castShadow = true; }
  span(a: Vector3, b: Vector3, k = 1) { this.visible = k > 0.002; if (!this.visible) return this; D.copy(b).sub(a).multiplyScalar(k); const l = D.length(); this.scale.set(this.thick, l, this.thick); this.position.copy(a).addScaledVector(D, 0.5); this.quaternion.copy(Q.setFromUnitVectors(UP, D.normalize())); return this; }
}
/** Puts a thing at a place of the picture. */
export const stand = (o: { position: Vector3 }, px: number, py: number, z = 0) => { const q = at(px, py, z); o.position.set(q.x, q.y, z); };

/** A line through many points, drawn from the first to the last. */
export class Trace extends Group {
  private lines: Line[]; private dots: Mesh[];
  constructor(n: number, color: string, thick = 0.4) { super(); this.lines = Array.from({ length: n - 1 }, () => new Line(color, thick)); this.dots = Array.from({ length: n }, () => new Mesh(new SphereGeometry(thick, 10, 8), this.lines[0]!.material)); this.add(...this.lines, ...this.dots); }
  /** `from` lets the start of the line leave too. */
  draw(p: Vector3[], k: number, from = 0) {
    const l = p.slice(1).map((q, i) => q.distanceTo(p[i]!)), all = l.reduce((a, b) => a + b, 0), a = from * all, b = k * all; let at = 0; this.visible = b - a > 0.01;
    if (!this.visible) return; const A = new Vector3(), B = new Vector3();
    l.forEach((d, i) => { const x = clamp((a - at) / d), y = clamp((b - at) / d); this.lines[i]!.span(A.lerpVectors(p[i]!, p[i + 1]!, x), B.lerpVectors(p[i]!, p[i + 1]!, y), y > x ? 1 : 0); this.dots[i]!.position.copy(p[i]!); this.dots[i]!.visible = at >= a - 1e-6 && at < b; at += d; });
    const e = this.dots.at(-1)!; e.position.copy(p.at(-1)!); e.visible = b >= all - 1e-6;
  }
}
