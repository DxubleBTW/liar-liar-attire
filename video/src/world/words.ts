import { CanvasTexture, Mesh, MeshStandardMaterial, PlaneGeometry, SRGBColorSpace, type Texture } from "three";
import { arrive, clamp, go } from "../lib/ease";
import { canvas } from "./looks";
import { at, CM, WALL } from "./studio";

export interface Type { size: number; weight?: number; font?: string; color: string; align?: "left" | "center" | "right"; space?: number; line?: number; glow?: number }
/** All sizes of the film. Two weights: heavy for what you must see, plain for what explains it. */
const SCALE = { count: 540, number: 300, score: 220, title: 190, head: 104, text: 68, label: 42 } as const;
export const as = (size: keyof typeof SCALE, color: string, more: Partial<Type> = {}): Type => ({ size: SCALE[size], weight: size === "text" || size === "label" ? 650 : 800, color, ...more });
interface Set { t: Texture; w: number; h: number; base: number }
const cache = new Map<string, Set>();
const K = 2; // canvas pixels for one pixel of the picture

/** Words as a white picture with a clear ground. */
function set(text: string, { size, weight = 700, font = "Gabarito", space = size > 90 ? -0.02 : -0.005, line = 1.06, align = "left" }: Type): Set {
  const id = [text, size, weight, font, space, line, align].join("|"), hit = cache.get(id); if (hit) return hit;
  const rows = text.split("\n"), px = size * K, pad = px * 0.14, c = canvas(4, 4), g = c.getContext("2d")!;
  const dress = () => { g.font = `${weight} ${px}px "${font}"`; g.letterSpacing = `${space * px}px`; g.textBaseline = "alphabetic"; g.fillStyle = "#fff"; g.textAlign = align; };
  dress(); const wide = Math.max(...rows.map((r) => g.measureText(r).width));
  c.width = Math.ceil(wide + pad * 2); c.height = Math.ceil(px * (0.8 + 0.26 + (rows.length - 1) * line) + pad * 2);
  dress(); rows.forEach((r, i) => g.fillText(r, align === "left" ? pad : align === "center" ? c.width / 2 : c.width - pad, pad + px * (0.8 + i * line)));
  const t = new CanvasTexture(c); t.colorSpace = SRGBColorSpace; t.anisotropy = 8;
  const s = { t, w: c.width / K, h: c.height / K, base: (pad + px * 0.8) / K }; cache.set(id, s); return s;
}
/** Words painted on the wall. Things that hang in front throw their shadow on them. */
export class Word extends Mesh<PlaneGeometry, MeshStandardMaterial> {
  private now = ""; private own?: Texture; private made?: Set;
  constructor(private kind: Type, text = "") {
    super(new PlaneGeometry(1, 1), new MeshStandardMaterial({ color: kind.color, transparent: true, depthWrite: false, roughness: 1 }));
    this.receiveShadow = true; this.renderOrder = 2; if (text) this.say(text);
  }
  say(text: string) {
    if (text === this.now) return this; this.now = text; this.made = set(text, this.kind);
    this.own = this.made.t.clone(); this.own.needsUpdate = true; this.material.map = this.own; this.material.needsUpdate = true; return this;
  }
  get wide() { return this.made!.w - this.kind.size * 0.28; }
  /** Stands with its first baseline at a place of the picture. `up` goes from 0 (below its line) to 1 (there) to 2 (gone upwards). */
  put(px: number, py: number, up = 1, z = WALL + 0.25, grow = 1) {
    const { w, h, base } = this.made!, pad = this.kind.size * 0.14, a = this.kind.align ?? "left", mx = a === "left" ? w / 2 - pad : a === "right" ? pad - w / 2 : 0;
    this.visible = up > 0.001 && up < 1.999; if (!this.visible) return this;
    const q = at(px + mx * grow, py - (base - h / 2) * grow, z); this.position.set(q.x, q.y, z);
    this.scale.set((w / CM) * q.f * grow, (h / CM) * q.f * grow, 1);
    this.own!.offset.y = (1 - up) * 1.02; return this;
  }
  /** Comes up at `from` and leaves at `to`. */
  show(t: number, from: number, to: number, px: number, py: number, long = 0.55, z?: number) { return this.put(px, py, t < from ? 0 : arrive(t, from, long) + go(t, to, 0.35), z); }
  tint(color: string) { this.material.color.set(color); return this; }
}
export const fade = (t: number, from: number, to: number, long = 0.3) => clamp((t - from) / long) * (1 - clamp((t - to) / long));
