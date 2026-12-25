/** Runs the film behind the first page: which scene is on, where every square wants to be, and what the pointer does. */
import * as THREE from "three";
import type { ChapterId } from "../chapters";
import { Dots, HIGH, Shirt, Turner, type Garment } from "./cloth";
import { alongHanger, askSign, drop, field, FIELD, MADE_UP, NUMBERED, piles, printed, stairs, STRIPES, stripeSpot, SWAPPED, tellSign, towers, WRONG } from "./forms";
import { Room, type Break, type Tint } from "./room";
import { GLYPH, Tiles, TONES, type Face } from "./tiles";

export interface StageOptions {
  canvas: HTMLCanvasElement;
  host: HTMLElement;
  font: string;
  /** The visitor asked for less motion. */
  calm: boolean;
  shirt: string;
  garments: readonly Garment[];
  /** Previews in the sample: safe, warn, check. */
  verdicts: readonly [number, number, number];
  /** Shares out of 100 for each blind test: caught, sent to a person, missed. */
  blind: readonly (readonly [number, number, number])[];
  /** One label for each verdict pile. The stage moves them. */
  labels: readonly HTMLElement[];
  /** Says what kind of picture this is. It sits above the shirt. */
  stamp: HTMLElement;
  onFound(square: number): void;
  onSide(ai: boolean): void;
  /** How much of the shirt the dots have painted, in percent. */
  onPaint(percent: number): void;
  /** This computer is far too slow, or it took the graphics chip away. */
  onTrouble(): void;
}

/** The room is always blue. It only gets a little lighter, darker or colder from scene to scene. */
const TINTS: Record<ChapterId, Tint> = {
  loose: ["#2a4aa8", "#0c1a44", "#050a1c"],
  shirt: ["#2c50ba", "#0d1d4e", "#050a1f"],
  repaint: ["#244ba4", "#0a1a42", "#04091b"],
  wrong: ["#24409a", "#0a163c", "#040818"],
  clothes: ["#2b55b4", "#0c1f4c", "#050b1e"],
  verdicts: ["#26459f", "#0b1840", "#04091a"],
  blind: ["#2750b0", "#0b1c48", "#04091d"],
  asks: ["#2846a6", "#0b1944", "#05091c"],
  yours: ["#3059c8", "#0e2156", "#060c22"],
};
/** How the picture changes on the way into each scene. */
const BREAKS: Record<ChapterId, Break> = { loose: "squares", shirt: "curtain", repaint: "mosaic", wrong: "slices", clothes: "sway", verdicts: "drop", blind: "squares", asks: "ring", yours: "curtain" };
const ORDER = Object.keys(TINTS) as ChapterId[];
interface Pose { x: number; y: number; size: number; tilt: number; turn: number; near: number; mirror: number }
/** Beside the words on a wide screen, between them on a narrow one. */
const WIDE: Record<ChapterId, Pose> = {
  loose: { x: 2.2, y: 0, size: 1, tilt: 0, turn: 0, near: 15, mirror: 1 },
  shirt: { x: 2.85, y: 0.05, size: 0.69, tilt: 0, turn: -0.14, near: 15, mirror: 0.9 },
  repaint: { x: 2.85, y: 0.05, size: 0.69, tilt: 0, turn: -0.08, near: 14.6, mirror: 1 },
  wrong: { x: 3.1, y: -0.1, size: 0.67, tilt: 0, turn: -0.18, near: 14.8, mirror: 0.8 },
  clothes: { x: 2.9, y: 0.1, size: 0.74, tilt: 0.1, turn: 0, near: 15, mirror: 1 },
  verdicts: { x: 2.7, y: -1.25, size: 0.61, tilt: 0.03, turn: -0.16, near: 15, mirror: 1 },
  blind: { x: 2.05, y: -0.1, size: 0.56, tilt: -0.88, turn: 0, near: 15, mirror: 0.25 },
  asks: { x: 2.7, y: 0.3, size: 0.66, tilt: 0, turn: -0.3, near: 15, mirror: 1 },
  yours: { x: 2.2, y: -0.7, size: 0.7, tilt: 0, turn: -0.16, near: 15, mirror: 1 },
};
const TALL: Record<ChapterId, Pose> = {
  loose: { x: 0, y: 0.7, size: 0.62, tilt: 0, turn: 0, near: 21, mirror: 1 },
  shirt: { x: 0, y: 0.75, size: 0.5, tilt: 0, turn: 0, near: 21, mirror: 1 },
  repaint: { x: 0, y: 0.75, size: 0.5, tilt: 0, turn: 0, near: 21, mirror: 1 },
  wrong: { x: 0, y: 0.75, size: 0.5, tilt: 0, turn: 0, near: 21, mirror: 1 },
  clothes: { x: 0, y: 1.45, size: 0.42, tilt: 0.1, turn: 0, near: 21, mirror: 1 },
  verdicts: { x: 0, y: 1.05, size: 0.42, tilt: 0.03, turn: 0, near: 21, mirror: 1 },
  blind: { x: 0, y: 0.7, size: 0.45, tilt: -0.8, turn: 0, near: 21, mirror: 0.3 },
  asks: { x: 0, y: -3.1, size: 0.42, tilt: 0, turn: -0.2, near: 21, mirror: 0 },
  yours: { x: 0, y: 0.8, size: 0.5, tilt: 0, turn: 0, near: 21, mirror: 1 },
};
/** How far each shape reaches up and down from its middle, so it fits between the words on any phone. */
const REACH: Record<ChapterId, readonly [number, number]> = {
  loose: [3, 3], shirt: [4.6, 4.6], repaint: [4.6, 4.6], wrong: [4.6, 4.6], clothes: [4.7, 5.1], verdicts: [5.2, 4.1], blind: [3.8, 4], asks: [4.7, 5.5], yours: [4.6, 1.6],
};
const PIVOT = 4.1;
const RESULT: readonly Face[] = [{ glyph: GLYPH.tick, color: TONES.good }, { glyph: GLYPH.ask, color: TONES.ask }, { glyph: GLYPH.cross, color: TONES.bad }];
const VERDICT: readonly Face[] = [{ glyph: GLYPH.tick, color: TONES.good }, { glyph: GLYPH.mark, color: TONES.note }, { glyph: GLYPH.ask, color: TONES.ask }];

interface Body {
  i: number; at: THREE.Vector3; v: THREE.Vector3; q: THREE.Quaternion; size: number; bright: number; hot: number;
  scene: ChapterId; tab: number; since: number; next: { scene: ChapterId; tab: number; at: number } | null;
  orbit: { a: number; r: number; z: number; speed: number; lean: number; size: number }; spin: THREE.Vector3; landed: boolean;
}
interface Want { p: THREE.Vector3; q: THREE.Quaternion; size: number; bright: number; hot: number; face: Face; pull: number; drag: number }

const { lerp, clamp } = THREE.MathUtils;
/** The same numbers on every visit. */
const random = (seed: number) => () => { seed = (seed * 16807) % 2147483647; return seed / 2147483647; };

export class Stage {
  private readonly room: Room;
  private readonly tiles: Tiles;
  private readonly rig = new THREE.Group();
  private readonly lampOnShirt = { lamp: { value: new THREE.Vector2(0.5, 0.6) } };
  private shirt: Shirt | null = null;
  private dots: Dots | null = null;
  private readonly turner = new Turner(this.lampOnShirt);
  private readonly bodies: Body[];
  private readonly rand = random(20261);
  private readonly heap: ReturnType<typeof piles>;
  private readonly want: Want = { p: new THREE.Vector3(), q: new THREE.Quaternion(), size: 1, bright: 1, hot: 0, face: Tiles.own(0), pull: 7, drag: 2.4 };

  private scene: ChapterId = "loose";
  private tab = 0;
  private changed = 0;
  private clock = 0;
  private last = 0;
  private request = 0;
  /** Seconds of very slow frames, less the seconds of good ones. */
  private crawl = 0;
  private slide = 0;
  private slideGoal = 0;
  private painted = -1;
  private wide = true;
  private span = 13.8;
  private readonly pose: Pose = { ...WIDE.loose };
  private readonly speed: Record<keyof Pose, number> = { x: 0, y: 0, size: 0, tilt: 0, turn: 0, near: 0, mirror: 0 };

  private readonly mouse = new THREE.Vector2(0.2, 0.1);
  private here = false;
  private force = 0;
  private readonly aim = new THREE.Vector3();
  private readonly local = new THREE.Vector3(99, 99, 0);
  private readonly ray = new THREE.Raycaster();
  private held: Body | null = null;
  private readonly hand = new THREE.Vector3();
  private readonly toss = new THREE.Vector3();
  private press = { x: 0, y: 0, at: 0 };

  private readonly found = new Set<number>();
  private turn = 0; private turnGoal = 0; private turnSpeed = 0; private lag = 0; private turning = false; private side = false; private showAiAt = Infinity;
  private swing = 0; private swingSpeed = 0;
  private readonly stop = new AbortController();
  private readonly watch: IntersectionObserver;
  private readonly fit: ResizeObserver;
  /** An open answer or a late font moves the words. */
  private readonly moved = new ResizeObserver(() => { this.read(); this.wake(); });
  private seen = true;

  constructor(private readonly o: StageOptions) {
    this.room = new Room(o.canvas, TINTS.loose, o.calm);
    const { scene, renderer } = this.room;
    this.tiles = new Tiles(o.font);
    this.heap = piles(o.verdicts);
    scene.add(this.rig);
    this.rig.add(this.tiles.mesh, this.turner.group);
    this.light(scene, renderer);
    const r = this.rand;
    this.bodies = Array.from({ length: FIELD }, (_, i): Body => ({
      i, at: new THREE.Vector3((r() - 0.5) * 26, (r() - 0.5) * 16, -26 - r() * 16), v: new THREE.Vector3(), q: new THREE.Quaternion().setFromEuler(new THREE.Euler(r() * 6, r() * 6, r() * 6)),
      size: 1, bright: 1, hot: 0, scene: "loose", tab: 0, since: 0, next: null, landed: false,
      orbit: i < NUMBERED ? { a: i * 2.39996, r: 1.1 + 4.3 * Math.sqrt((i + 0.5) / NUMBERED), z: (r() - 0.5) * 6.5, speed: 0.1 + 0.13 * r(), lean: r() * 6, size: 1.12 }
        : { a: r() * 6.283, r: 5 + r() * 8, z: -4 - r() * 11, speed: 0.03 + r() * 0.05, lean: r() * 6, size: 0.16 + r() * 0.26 },
      spin: new THREE.Vector3(r() - 0.5, r() - 0.5, r() - 0.5),
    }));
    this.listen();
    this.fit = new ResizeObserver(() => this.resize());
    for (const words of o.host.querySelectorAll(".scene > *")) this.moved.observe(words);
    this.fit.observe(o.host);
    this.watch = new IntersectionObserver(([e]) => { this.seen = e!.isIntersecting; this.wake(); });
    this.watch.observe(o.host);
    this.resize();
    this.settlePose();
  }

  /** The pictures come after the first frames, so the squares can fly in at once. */
  async load(): Promise<void> {
    this.wake();
    const shirt = await Shirt.create(this.o.shirt, this.lampOnShirt);
    if (this.stop.signal.aborted) return;
    this.shirt = shirt;
    this.dots = new Dots(shirt.texture, this.lampOnShirt, this.o.font, this.rand);
    this.rig.add(shirt.mesh, this.dots.points);
    this.resize();
    await this.turner.load(this.o.garments);
  }

  private light(scene: THREE.Scene, renderer: THREE.WebGLRenderer): void {
    // A few soft panels to reflect. A real room picture would show windows on every square.
    const box = new THREE.Scene();
    const panel = (color: string, power: number, w: number, h: number, at: [number, number, number]): void => {
      const m = new THREE.Mesh(new THREE.PlaneGeometry(w, h), new THREE.MeshBasicMaterial({ color: new THREE.Color(color).multiplyScalar(power), side: THREE.DoubleSide }));
      m.position.set(...at); m.lookAt(0, 0, 0); box.add(m);
    };
    box.background = new THREE.Color("#0a1230");
    panel("#dfe9ff", 5.5, 9, 2.2, [0, 7, 3]); panel("#7fa0ff", 3, 2, 8, [-8, 1, 2]); panel("#ffb8dc", 2.2, 1.6, 7, [8, 0, 1]); panel("#ffffff", 7, 2, 1, [3, 4, 8]); panel("#5a7cff", 1.6, 12, 3, [0, -7, 2]);
    const maker = new THREE.PMREMGenerator(renderer);
    scene.environment = maker.fromScene(box, 0.035).texture;
    scene.environmentIntensity = 0.55;
    maker.dispose();
    const key = new THREE.DirectionalLight("#ffffff", 1.5);
    key.position.set(-4, 7, 8);
    const rim = new THREE.DirectionalLight("#6f8fff", 2);
    rim.position.set(3, -4, -6);
    this.lamp.position.set(2, 2, 5);
    scene.add(key, rim, this.lamp);
  }
  private readonly lamp = new THREE.PointLight("#cfdcff", 60, 30, 1.7);

  private resize(): void {
    const { clientWidth: w, clientHeight: h } = this.o.host;
    if (!w || !h) return;
    this.wide = w / h > 1.05;
    const ratio = Math.min(1.75, window.devicePixelRatio);
    this.room.resize(w, h);
    this.read();
    this.span = 2 * 15 * Math.tan(THREE.MathUtils.degToRad(16)) * (w / h);
    if (this.dots) { this.dots.high = h * ratio; this.dots.spread = this.wide ? 1 : 0.72; }
  }
  /** Where the words of this scene are, in shares of the screen from its top left. The last one is the free space for a phone. */
  private words: { x0: number; y0: number; x1: number; y1: number }[] = [];
  private free = { top: 0.2, bottom: 0.6 };
  private read(): void {
    const scene = this.o.host.querySelector<HTMLElement>(`.scene-${this.scene}`);
    const { clientWidth: w, clientHeight: h } = this.o.host;
    if (!scene || !w || !h) return;
    const boxes = [...scene.children].map((e) => e as HTMLElement).map((e) => ({ x0: e.offsetLeft / w, y0: e.offsetTop / h, x1: (e.offsetLeft + e.offsetWidth) / w, y1: (e.offsetTop + e.offsetHeight) / h }));
    this.words = boxes;
    const [title, notes] = boxes;
    // The FAQ has its list right under the title, so the free space is below it.
    this.free = this.scene === "asks" ? { top: notes!.y1, bottom: 1 - 74 / h } : { top: title!.y1, bottom: notes!.y0 };
  }
  private goalPose(): Pose {
    const p = (this.wide ? WIDE : TALL)[this.scene];
    const k = this.wide ? Math.min(1.12, this.span / 13.8) : Math.min(1.5, (this.span / 15) * 21 / 5.75);
    if (this.wide) return { ...p, x: p.x * (this.span / 13.8), size: p.size * k };
    const high = 2 * p.near * Math.tan(THREE.MathUtils.degToRad(16));
    const [up, down] = REACH[this.scene];
    const { top, bottom } = this.free;
    // With no room left, as with an open answer on a very small phone, the shape makes way.
    const size = bottom - top < 0.1 ? 0.01 : Math.min(p.size * k, ((bottom - top) * high * 0.97) / (up + down));
    return { ...p, size, y: (0.5 - (top + bottom) / 2) * high - 0.1 - (size * (up - down)) / 2 };
  }
  private settlePose(): void { Object.assign(this.pose, this.goalPose()); }

  /** Goes to a scene, or to another tab of the same scene. */
  go(scene: ChapterId, tab: number): void {
    const now = this.clock;
    if (scene !== this.scene) {
      const toward = ORDER.indexOf(scene) > ORDER.indexOf(this.scene) ? 1 : -1;
      const was = this.scene;
      this.scene = scene;
      this.changed = now;
      this.room.change(TINTS[scene], toward, BREAKS[scene]);
      this.room.ripple(this.pose.x, 0, 1.4);
      this.held = null;
      if (scene === "wrong") this.found.clear();
      if (scene === "clothes") { this.turn = this.turnGoal = -Math.PI * 2; this.turnSpeed = 0; }
      for (const b of this.bodies) b.next = { scene, tab, at: now + this.delay(b.i, scene, was) };
      if (!this.o.calm) this.shove(scene);
    } else if (tab !== this.tab) {
      for (const b of this.bodies) b.next = { scene, tab, at: now + (scene === "blind" ? (b.i % 10 + Math.floor(b.i / 10)) * 0.028 : scene === "shirt" ? b.i * 0.014 : scene === "asks" ? (b.i % 9) * 0.012 : 0) };
    }
    if (scene === "clothes") {
      const n = tab;
      this.turner.wear(n, this.o.garments[n]!.spot);
      // First the shop's photo, then it turns by itself to what the AI made of it.
      this.turnGoal = (Math.round(this.turnGoal / (Math.PI * 2)) + 1) * Math.PI * 2;
      this.showAiAt = now + 2.1;
    }
    this.tab = tab;
    this.read();
    this.wake();
  }
  /** Leans the room a little toward the next scene (up to 0.5) or the one before (down to -0.5). */
  scroll(slide: number): void { this.slideGoal = slide; }
  /** Drops what the finger holds, because the finger turned out to be scrolling. */
  letGo(): void { this.held = null; this.turning = false; delete this.o.host.dataset.held; }

  reveal(): void { for (const i of WRONG) this.find(i); }
  turnTo(ai: boolean): void { this.showAiAt = Infinity; const now = Math.round(this.turnGoal / Math.PI); if ((now % 2 !== 0) !== ai) this.turnGoal = (now + 1) * Math.PI; this.wake(); }

  private delay(i: number, scene: ChapterId, was: ChapterId): number {
    if (this.o.calm) return 0;
    if (i >= NUMBERED && scene !== "blind" && scene !== "verdicts") return (i % 17) * 0.02;
    switch (scene) {
      case "shirt": return i * 0.017;
      case "clothes": return i * 0.02;
      case "asks": return i * 0.016;
      case "yours": return i * 0.028;
      case "blind": return (i % 10 + Math.floor(i / 10)) * 0.026;
      case "loose": return ((i * 7) % 28) * 0.008;
      case "wrong": return was === "repaint" ? 0 : i * 0.012;
      default: return 0;
    }
  }
  /** The push that starts a change of scene. Each one leaves in its own way. */
  private shove(scene: ChapterId): void {
    for (const b of this.bodies) {
      const { x, y } = b.at;
      const r = Math.max(1, Math.hypot(x, y));
      if (scene === "verdicts") b.v.y += 10 + this.rand() * 9;
      else if (scene === "shirt" || scene === "clothes") b.v.add(new THREE.Vector3((-y / r) * 9, (x / r) * 9, 3));
      else if (scene === "loose" || scene === "yours" || scene === "asks") b.v.add(new THREE.Vector3((x / r) * 9, (y / r) * 7, 5 * this.rand()));
      else if (scene === "blind") b.v.add(new THREE.Vector3(0, 2, 7 * this.rand()));
    }
  }

  private glitter(b: Body, w: Want, near = 1): void {
    const { a, r, z, speed, lean, size } = b.orbit;
    const t = a + this.clock * speed;
    w.p.set(Math.cos(t) * r * 1.25 - 1.5, Math.sin(t) * r * 0.62 + Math.sin(this.clock * 0.4 + lean) * 0.3, z);
    this.tumble(b, w.q);
    w.size = size * near;
    w.bright = 0.85;
    w.pull = 6;
    w.drag = 2.6;
    w.face = Tiles.own(b.i);
  }
  private readonly angles = new THREE.Euler();
  private readonly seenAt = new THREE.Vector3();
  private tumble(b: Body, q: THREE.Quaternion): void { const t = this.clock; q.setFromEuler(this.angles.set(b.spin.x * t * 0.9 + b.orbit.lean + b.v.y * 0.1, b.spin.y * t * 1.1 + b.v.x * 0.1, b.spin.z * t * 0.6)); }

  /** Where a square wants to be right now. */
  private aimFor(b: Body): Want {
    const w = this.want;
    const { i } = b;
    const t = this.clock;
    const numbered = i < NUMBERED;
    w.bright = 1; w.hot = 0; w.pull = 62; w.drag = 9.5; w.q.identity(); w.face = Tiles.own(i);
    switch (b.scene) {
      case "loose": {
        if (!numbered) { this.glitter(b, w); break; }
        const { a, r, z, speed, lean, size } = b.orbit;
        const at = a + t * speed;
        w.p.set(Math.cos(at) * r * 1.2, Math.sin(at) * r * 0.66 + Math.sin(t * 0.5 + lean) * 0.3, z + Math.sin(at * 2 + lean) * 0.6);
        this.tumble(b, w.q);
        w.size = size; w.pull = 7; w.drag = 2.3;
        // Dark behind the words, so the words win.
        const { x, y } = this.seenAt.copy(b.at).applyMatrix4(this.rig.matrixWorld).project(this.room.camera);
        const [left, top, far] = [x / 2 + 0.5, 0.5 - y / 2, 0.05];
        if (this.words.some((box) => left > box.x0 - far && left < box.x1 + far && top > box.y0 - far && top < box.y1 + far)) w.bright = 0.2;
        break;
      }
      case "shirt": {
        if (!numbered) { this.glitter(b, w); break; }
        if (b.tab === 1) { const s = stairs(i, t * 0.32); w.p.set(s.x * 1.32, s.y, s.z * 1.32); w.q.setFromAxisAngle(THREE.Object3D.DEFAULT_UP, s.face); w.size = 0.92; w.pull = 34; w.drag = 7.5; }
        else if (b.tab === 2) { const s = towers(i); w.p.set(s.x * 1.12, s.y * 0.98, s.z + 0.3); w.q.setFromEuler(this.angles.set(0, Math.sin(t * 0.7 + s.x) * 0.16, 0)); w.size = 1; }
        else { const s = printed(i); w.p.set(s.x, s.y, 0); w.size = 0.845; }
        break;
      }
      case "repaint": {
        if (!numbered) { this.glitter(b, w, 0.8); break; }
        const s = printed(i); w.p.set(s.x, s.y, -0.12); w.size = 0.845;
        break;
      }
      case "wrong": {
        if (!numbered) { this.glitter(b, w); break; }
        const s = printed(SWAPPED(i));
        const bad = WRONG.includes(i);
        if (i === MADE_UP) w.face = { glyph: GLYPH.made, color: Tiles.own(i).color };
        const open = this.found.has(i);
        const all = this.found.size === WRONG.length;
        w.p.set(s.x, s.y, open ? 0.95 : 0); w.size = open ? 1.02 : 0.845; w.hot = open ? 0.75 + 0.25 * Math.sin(t * 3.4 + i) : 0;
        w.bright = open ? 1 : all ? 0.3 : 1;
        // A small nudge for people who are stuck.
        if (bad && !open && t - b.since > 6 && !this.o.calm) { const beat = (t * 0.45 + i * 0.13) % 1; if (beat < 0.16) w.q.setFromEuler(this.angles.set(0, 0, Math.sin(beat * 78) * 0.2)); }
        break;
      }
      case "clothes": {
        if (b.tab === 2 && i < STRIPES.shop.count) {
          // One square for each stripe. On the try-on the last one finds no stripe.
          const s = stripeSpot(i, this.side);
          w.p.set(s.side * 3.45, (0.5 - (s.lost ? 0.96 : s.share)) * HIGH, 0.35);
          w.size = 0.92;
          if (s.lost) { w.hot = 0.42 + 0.14 * Math.sin(t * 4); w.q.setFromEuler(this.angles.set(0, 0, Math.sin(t * 13) * 0.13 * Math.max(0, Math.sin(t * 1.7)))); }
          break;
        }
        // Everything else goes behind the shirt, so nothing covers a stripe.
        if (b.tab === 2) { this.glitter(b, w, numbered ? 0.24 : 1); w.p.z = -3 - Math.abs(w.p.z) * 0.4; break; }
        const ring = numbered ? i / NUMBERED : b.orbit.a / 6.283;
        const a = ring * Math.PI * 2 + t * (numbered ? 0.24 : 0.17);
        const r = numbered ? 5.7 : 6.5 + (b.orbit.r - 9) * 0.2;
        const lift = numbered ? 0 : (b.orbit.size - 0.29) * 5;
        w.p.set(Math.cos(a) * r, Math.sin(a) * -r * 0.16 + Math.cos(a) * 1.25 + lift - 0.2, Math.sin(a) * r);
        w.q.setFromEuler(this.angles.set(0, Math.PI / 2 - a, 0.2));
        if (!numbered) this.tumble(b, w.q);
        w.size = numbered ? 0.74 : b.orbit.size * 0.75; w.pull = 30; w.drag = 7;
        break;
      }
      case "verdicts": {
        const spot = this.heap[i];
        if (!spot) { this.glitter(b, w); break; }
        const age = t - b.since - 0.42 - spot.pile * 0.16 - spot.step * 0.055;
        const above = 11;
        const picked = b.tab === spot.pile;
        w.p.set(spot.x, spot.y + (this.o.calm ? 0 : drop(age, above)), picked ? 1.15 : 0);
        if (age > 0.72 && !b.landed) { b.landed = true; if (spot.step === 0) this.room.ripple(this.pose.x + spot.x * this.pose.size, 0, 1); }
        w.face = VERDICT[spot.pile]!;
        w.size = 0.98; w.bright = picked ? 1.08 : 0.42;
        if (age > 0 && age < 2.4) { w.pull = 420; w.drag = 41; }
        break;
      }
      case "blind": {
        const s = field(i);
        const shares = this.o.blind[b.tab]!;
        const kind = i < shares[0] ? 0 : i < shares[0] + shares[1] ? 1 : 2;
        const dx = s.x - this.local.x, dy = s.y - this.local.y;
        const near = this.here ? Math.exp(-(dx * dx + dy * dy) * 0.32) : 0;
        w.p.set(s.x, s.y, Math.sin(t * 1.5 + s.x * 0.55 - s.y * 0.7) * 0.22 + near * 1.35 + (kind === 2 ? 0.25 : 0));
        w.q.setFromEuler(this.angles.set(-dy * near * 0.3, dx * near * 0.3, 0));
        w.face = RESULT[kind]!;
        w.size = 0.96; w.hot = kind === 2 ? 0.28 : 0;
        break;
      }
      case "asks": {
        if (!numbered) { this.glitter(b, w); break; }
        // A question, until somebody opens one.
        const told = b.tab > 0 && (this.o.calm || t - b.since > 0.5);
        const s = told ? tellSign(i) : askSign(i);
        const wave = Math.sin(t * 1.5 - s.y * 0.55);
        w.p.set(s.x, s.y, wave * 0.16);
        w.q.setFromEuler(this.angles.set(0, wave * 0.14, s.lean));
        w.size = 0.9;
        if (!told) w.face = { glyph: GLYPH.ask, color: Tiles.own(i).color };
        break;
      }
      case "yours": {
        if (!numbered) { this.glitter(b, w, 1.15); break; }
        const s = alongHanger(i / NUMBERED);
        const [c, k] = [Math.cos(this.swing), Math.sin(this.swing)];
        const [x, y] = [s.x, s.y - PIVOT];
        w.p.set(c * x - k * y, k * x + c * y + PIVOT, Math.sin(t * 1.6 + i * 0.45) * 0.14);
        w.q.setFromEuler(this.angles.set(0, Math.sin(t * 1.6 + i * 0.45) * 0.35, this.swing));
        w.size = 0.72;
      }
    }
    return w;
  }

  private listen(): void {
    const { host } = this.o;
    const on = <K extends keyof HTMLElementEventMap>(name: K, run: (e: HTMLElementEventMap[K]) => void): void => host.addEventListener(name, run, { signal: this.stop.signal });
    const point = (e: PointerEvent): void => { const r = host.getBoundingClientRect(); this.mouse.set(((e.clientX - r.left) / r.width) * 2 - 1, 1 - ((e.clientY - r.top) / r.height) * 2); };
    // The browser may take the graphics chip away for a moment. It is only trouble when it does not come back.
    this.o.canvas.addEventListener("webglcontextlost", () => setTimeout(() => { if (!this.stop.signal.aborted && this.room.renderer.getContext().isContextLost()) this.o.onTrouble(); }, 2500), { signal: this.stop.signal });
    on("pointermove", (e) => {
      const [x, y] = [this.mouse.x, this.mouse.y];
      point(e);
      this.here = true;
      this.force = Math.min(1, this.force + 0.07);
      if (this.turning) { const d = (this.mouse.x - x) * 2.9; this.turn += d; this.turnSpeed = lerp(this.turnSpeed, (d / Math.max(0.004, performance.now() - this.press.at)) * 1000, 0.5); this.press.at = performance.now(); }
      if (this.scene === "yours") this.swingSpeed += (this.mouse.x - x) * 1.5 * (Math.abs(this.local.x) < 6 ? 1 : 0) + (this.mouse.y - y) * 0;
    });
    on("pointerleave", () => { this.here = false; });
    on("pointerdown", (e) => {
      if (!e.isPrimary || e.button > 0 || (e.target as Element).closest("a, button, summary")) return;
      point(e);
      this.here = true;
      this.track();
      this.press = { x: e.clientX, y: e.clientY, at: performance.now() };
      const hit = this.under();
      if (hit) { this.held = hit; this.hand.copy(hit.at); this.toss.set(0, 0, 0); }
      else if (this.scene === "clothes") { this.turning = true; this.turnSpeed = 0; this.showAiAt = Infinity; }
      if (hit || this.turning) { host.setPointerCapture(e.pointerId); host.dataset.held = ""; }
      else if (this.scene === "loose") { for (const b of this.bodies) this.kick(b, this.local, 9); this.room.ripple(this.aim.x, 0, 1.6); }
    });
    const up = (e: PointerEvent): void => {
      delete host.dataset.held;
      if (this.turning) {
        this.turning = false;
        this.turnGoal = Math.round((this.turn + this.turnSpeed * 0.22) / Math.PI) * Math.PI;
      }
      const b = this.held;
      this.held = null;
      if (!b) return;
      const tap = Math.hypot(e.clientX - this.press.x, e.clientY - this.press.y) < 8;
      if (tap && this.scene === "wrong") { if (WRONG.includes(b.i)) this.find(b.i); else if (b.i < NUMBERED) this.tiles.whirl(b.i); }
      else if (tap) { this.tiles.whirl(b.i); b.v.z += 6; }
      else { b.v.copy(this.toss).multiplyScalar(1.15).clampLength(0, 34); this.room.ripple(this.aim.x, 0, 1); }
    };
    on("pointerup", up);
    on("pointercancel", up);
    document.addEventListener("visibilitychange", () => this.wake(), { signal: this.stop.signal });
  }
  private find(i: number): void {
    if (this.found.has(i)) return;
    // Two squares traded places, so finding one shows the other.
    const pair = SWAPPED(i) === i ? [i] : [i, SWAPPED(i)];
    for (const n of pair) { this.found.add(n); this.tiles.whirl(n); this.bodies[n]!.v.z += 9; }
    if (this.found.size === WRONG.length) this.room.ripple(this.pose.x, 0, 2.4);
    this.o.onFound(i);
    this.wake();
  }
  private kick(b: Body, from: THREE.Vector3, power: number): void {
    const away = b.at.clone().sub(from);
    const far = Math.max(0.7, away.length());
    b.v.addScaledVector(away.normalize(), power / Math.sqrt(far));
  }
  /** The square under the pointer that is closest to us. */
  private under(): Body | null {
    const inverse = this.rig.matrixWorld.clone().invert();
    const { origin, direction } = this.ray.ray.clone().applyMatrix4(inverse);
    let best: Body | null = null;
    for (const b of this.bodies) {
      if (b.size < 0.3) continue;
      const along = b.at.clone().sub(origin).dot(direction);
      const miss = origin.clone().addScaledVector(direction, along).distanceTo(b.at);
      if (miss < b.size * 0.56 && (!best || b.at.z > best.at.z)) best = b;
    }
    // In the scenes with a shirt that turns, only the ring in front of it can be held.
    return best && this.scene === "clothes" && best.at.z < 0.5 ? null : best;
  }
  private readonly plane = new THREE.Plane(new THREE.Vector3(0, 0, 1), 0);
  private track(): void {
    this.ray.setFromCamera(this.mouse, this.room.camera);
    this.ray.ray.intersectPlane(this.plane, this.aim);
    if (this.scene === "blind") {
      const inverse = this.rig.matrixWorld.clone().invert();
      const { origin, direction } = this.ray.ray.clone().applyMatrix4(inverse);
      const t = -origin.z / direction.z;
      this.local.copy(origin).addScaledVector(direction, t > 0 ? t : 999);
    } else this.local.copy(this.rig.worldToLocal(this.aim.clone()));
  }

  private wake(): void { if (!this.request && this.seen && !document.hidden && !this.stop.signal.aborted) { this.last = 0; this.request = requestAnimationFrame(this.frame); } }
  private readonly frame = (now: number): void => {
    this.request = 0;
    if (this.stop.signal.aborted || !this.seen || document.hidden) return;
    const real = this.last ? (now - this.last) / 1000 : 0.016;
    const dt = Math.min(0.036, real);
    this.last = now;
    this.clock += dt;
    this.step(dt);
    // A few slow frames are normal while the pictures load. Seconds of them are not.
    this.crawl = Math.max(0, this.crawl + (real > 0.09 ? Math.min(real, 0.5) : -real));
    if (this.crawl > 3) { this.o.onTrouble(); return; }
    if (real < 0.2 && this.room.keepUp(real)) this.resize();
    this.request = requestAnimationFrame(this.frame);
  };

  private step(dt: number): void {
    const { calm } = this.o;
    const t = this.clock;
    const age = t - this.changed;
    const goal = this.goalPose();
    for (const k of Object.keys(goal) as (keyof Pose)[]) {
      if (calm) { this.pose[k] = goal[k]; continue; }
      this.speed[k] += ((goal[k] - this.pose[k]) * 30 - this.speed[k] * 9.4) * dt;
      this.pose[k] += this.speed[k] * dt;
    }
    const lean = this.here && !calm ? 1 : 0;
    const { x, y, size, tilt, turn, near, mirror } = this.pose;
    this.rig.position.set(x, y, 0);
    this.rig.scale.setScalar(size);
    const soft = 1 - Math.exp(-dt * 4);
    this.rig.rotation.x += (tilt - this.mouse.y * 0.09 * lean - this.rig.rotation.x) * soft;
    this.rig.rotation.y += (turn + this.mouse.x * 0.17 * lean + (calm ? 0 : this.slide * 0.42) - this.rig.rotation.y) * soft;
    this.rig.updateMatrixWorld();
    const { camera } = this.room;
    camera.position.set(this.mouse.x * 0.35 * lean, (this.wide ? 0.25 : 0) + (calm ? 0 : this.slide * 0.5), near + (calm ? 0 : Math.abs(this.slide) * 1.5));
    camera.lookAt(0, this.wide ? 0 : -0.1, 0);
    camera.updateMatrixWorld();

    this.track();
    const lamp = this.here ? this.mouse : new THREE.Vector2(((x - 1.1) / this.span) * 2 + Math.sin(t * 0.4) * 0.12, 0.34 + Math.cos(t * 0.33) * 0.14);
    this.room.lamp.lerp(new THREE.Vector2(lamp.x * 0.5 + 0.5, lamp.y * 0.5 + 0.5), 1 - Math.exp(-dt * 5));
    const spot = new THREE.Vector3(this.room.lamp.x * 2 - 1, this.room.lamp.y * 2 - 1, 0.5).unproject(camera).sub(camera.position);
    const onPlane = camera.position.clone().addScaledVector(spot, -camera.position.z / spot.z);
    this.lamp.position.set(onPlane.x, onPlane.y, this.scene === "loose" ? 4 : 7);
    // Low where the numbers have to be read. A bright spot would hide one.
    this.lamp.intensity = this.scene === "loose" ? 26 : this.scene === "clothes" ? 16 : 1.6;
    const onShirt = this.rig.worldToLocal(onPlane.clone());
    this.lampOnShirt.lamp.value.lerp(new THREE.Vector2(clamp(onShirt.x / 11.13 + 0.5, 0.18, 0.82), clamp(onShirt.y / 11.13 + 0.5, 0.2, 0.86)), 1 - Math.exp(-dt * 6));
    this.force *= Math.exp(-dt * 0.8);
    this.slide += (this.slideGoal - this.slide) * (1 - Math.exp(-dt * 9));

    const hidden = this.paint(dt, age);
    this.turnGarment(dt, age);
    this.swingSpeed += (-Math.sin(this.swing) * 9 - this.swingSpeed * 0.75 + (calm ? 0 : Math.sin(t * 0.8) * 0.12)) * dt;
    this.swing = clamp(this.swing + this.swingSpeed * dt, -0.6, 0.6);

    for (const b of this.bodies) this.move(b, dt, hidden);
    this.tiles.commit();
    this.moveLabels(age);
    this.room.draw(dt, t, mirror);
  }

  private move(b: Body, dt: number, hidden: number): void {
    const { calm } = this.o;
    if (b.next && this.clock >= b.next.at) { if (b.next.scene !== b.scene || b.scene === "asks") { b.since = this.clock; b.landed = false; } b.scene = b.next.scene; b.tab = b.next.tab; b.next = null; }
    const w = this.aimFor(b);
    this.tiles.show(b.i, w.face, calm || hidden > 0.9);
    const ease = calm ? 1 : 1 - Math.exp(-dt * 7);
    if (this.held === b) {
      // The square is the hand: it follows with no delay.
      const to = this.local.clone().setZ(Math.max(1.6, b.at.z));
      const was = b.at.clone();
      b.at.lerp(to, 1 - Math.exp(-dt * 30));
      this.toss.lerp(b.at.clone().sub(was).divideScalar(dt), 0.35);
      b.v.copy(this.toss);
      b.q.slerp(new THREE.Quaternion().setFromEuler(new THREE.Euler(clamp(-this.toss.y * 0.03, -0.7, 0.7), clamp(this.toss.x * 0.03, -0.7, 0.7), 0)), ease);
    } else if (calm) { b.at.copy(w.p); b.q.copy(w.q); }
    else {
      const flat = b.scene !== "loose" && w.pull > 20;
      if (this.here && b.scene !== "blind" && b.scene !== "verdicts") {
        const away = b.at.clone().sub(this.local);
        away.z *= 0.5;
        const far = away.length();
        const reach = flat ? 0.95 : 2.2;
        if (far < reach) b.v.addScaledVector(away.normalize(), (reach - far) * (flat ? 13 : 32) * dt * (0.12 + this.force));
      }
      // Two small steps keep the stiff ones steady.
      for (let k = 0; k < 2; k++) {
        const h = dt / 2;
        b.v.addScaledVector(w.p.clone().sub(b.at), w.pull * h).multiplyScalar(Math.exp(-w.drag * h));
        b.at.addScaledVector(b.v, h);
      }
      if (flat) w.q.multiply(new THREE.Quaternion().setFromEuler(new THREE.Euler(clamp(-b.v.y * 0.045, -0.9, 0.9), clamp(b.v.x * 0.045, -0.9, 0.9), 0)));
      b.q.slerp(w.q, 1 - Math.exp(-dt * (flat ? 11 : 6)));
    }
    b.size += (w.size - b.size) * ease;
    b.bright += (w.bright - b.bright) * ease;
    b.hot += (w.hot - b.hot) * ease;
    this.tiles.place(b.i, b.at, b.q, b.size * (b.i < NUMBERED ? 1 - hidden : 1), b.bright, b.hot, dt);
  }

  /** The repaint. Returns how far the real squares are hidden behind the dots. */
  private paint(dt: number, age: number): number {
    const { shirt, dots } = this;
    if (!shirt || !dots) return 0;
    const cloth = (on: number, speed = 5): void => { const now = shirt.mesh.material.uniforms.show!.value as number; shirt.show = now + (on - now) * (this.o.calm ? 1 : 1 - Math.exp(-dt * speed)); };
    let rush = 1;
    if (this.scene === "repaint") {
      const start = this.o.calm ? 0 : 0.95;
      if (age < start) { dots.progress = 1.1; dots.shown = 0; cloth(1, 9); }
      else {
        dots.shown = Math.min(1, dots.shown + dt / 0.12);
        const to = [0, 0.525, 1.1][this.tab]!;
        dots.progress = this.o.calm ? to : dots.progress + clamp(to - dots.progress, -dt * 1.5, dt * 0.36);
        const percent = this.tab === 0 ? 0 : Math.round(clamp(dots.progress / 1.05, 0, 1) * 100);
        if (percent !== this.painted) this.o.onPaint(this.painted = percent);
        if (dots.shown === 1) shirt.show = 0;
      }
    } else if (dots.shown > 0) {
      const home = this.scene === "wrong" || this.scene === "shirt";
      rush = 3.4;
      dots.progress = home ? 1.1 : 0;
      if (age > (home ? 0.5 : 0.1)) dots.shown = Math.max(0, dots.shown - dt / (home ? 0.16 : 0.6));
      if (home && age > 0.42) shirt.show = 1;
    } else {
      const on = this.scene === "wrong" || (this.scene === "shirt" && this.tab !== 2) ? 1 : 0;
      cloth(on);
    }
    dots.beam(this.room.lamp.x * 2 - 1, this.room.lamp.y * 2 - 1, this.room.camera.aspect);
    dots.update(dt, this.clock, rush);
    return dots.shown;
  }

  private turnGarment(dt: number, age: number): void {
    const on = this.scene === "clothes" ? 1 : 0;
    const { calm } = this.o;
    const was = this.turner.shown;
    this.turner.shown = calm ? on : clamp(this.turner.shown + (on && age > 0.15 ? dt / 0.4 : -dt / 0.22), 0, 1);
    if (!this.turner.shown && !was) return;
    if (this.clock > this.showAiAt) { this.showAiAt = Infinity; this.turnGoal = (Math.round(this.turnGoal / (2 * Math.PI)) * 2 + 1) * Math.PI; }
    if (calm) { this.turn = this.turnGoal; this.turnSpeed = 0; }
    else if (!this.turning) { this.turnSpeed += ((this.turnGoal - this.turn) * 26 - this.turnSpeed * 6.4) * dt; this.turn += this.turnSpeed * dt; }
    this.lag += (clamp(this.turnSpeed * 0.13, -1.1, 1.1) - this.lag) * (1 - Math.exp(-dt * 8));
    this.turner.group.rotation.z = calm ? 0 : Math.sin(this.clock * 0.9) * 0.018;
    this.turner.update(dt, this.clock, this.turn, calm ? 0 : this.lag);
    const ai = Math.cos(this.turn) < 0;
    if (on && ai !== this.side) this.o.onSide(ai);
    this.side = ai;
  }

  private moveLabels(age: number): void {
    const on = this.scene === "verdicts" && (this.o.calm || age > 2);
    this.o.labels.forEach((el, pile) => {
      el.dataset.on = String(on);
      if (this.scene !== "verdicts") return;
      const mine = this.heap.filter((s) => s.pile === pile);
      const top = Math.max(...mine.map((s) => s.y));
      const at = this.rig.localToWorld(new THREE.Vector3((pile - 1) * 4, top + 0.95, pile === this.tab ? 1.15 : 0)).project(this.room.camera);
      this.pin(el, at);
    });
    const { stamp } = this.o;
    const shirt = this.scene === "clothes" || this.scene === "wrong";
    stamp.dataset.on = String(shirt && (this.o.calm || age > 0.9));
    // Square 11 sits at the bottom left when the stripes are counted. On a phone the label leaves it free.
    const aside = this.scene === "clothes" && this.tab === 2 && !this.wide ? 1.9 : 0;
    if (shirt) this.pin(stamp, this.rig.localToWorld(new THREE.Vector3(aside, this.scene === "clothes" ? -4.75 : 2.62, 0)).project(this.room.camera));
  }
  private pin(el: HTMLElement, at: THREE.Vector3): void {
    const { clientWidth: w, clientHeight: h } = this.o.host;
    el.style.transform = `translate(${((at.x * 0.5 + 0.5) * w).toFixed(1)}px, ${((0.5 - at.y * 0.5) * h).toFixed(1)}px) translate(-50%, -100%)`;
  }

  dispose(): void {
    this.stop.abort();
    cancelAnimationFrame(this.request);
    this.watch.disconnect();
    this.fit.disconnect(); this.moved.disconnect();
    this.tiles.dispose();
    this.room.dispose();
  }
}
