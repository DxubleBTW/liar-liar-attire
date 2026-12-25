/** The blank test shirt, the cloud of dots that paints a new one, and a real garment with two sides to its story. */
import * as THREE from "three";
import { INKS, inkOf, MADE_UP, NUMBERED, printed, SHIRT, SWAPPED, UNIT } from "./forms";
import { TALL } from "./tiles";

const load = (src: string): Promise<THREE.Texture> => new THREE.TextureLoader().loadAsync(src).then((t) => {
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 8;
  return t;
});
/** Moonlight on cloth: dark blue far from the pointer, close to white beside it. */
const LIT = `vec3 lit(vec2 at, vec2 lamp){ vec2 d = lamp - at; float l = clamp(exp(-dot(d, d) * 9.) * 1.0 + .06, 0., 1.); return mix(vec3(.03, .05, .17), vec3(.72, .78, .96), l); }`;

/** Shared by the shirt and the dots, so one can take the other's place without a jump. */
export interface Light { lamp: { value: THREE.Vector2 } }

export class Shirt {
  readonly mesh: THREE.Mesh<THREE.PlaneGeometry, THREE.ShaderMaterial>;
  constructor(readonly texture: THREE.Texture, light: Light) {
    this.mesh = new THREE.Mesh(new THREE.PlaneGeometry(SHIRT, SHIRT), new THREE.ShaderMaterial({
      transparent: true, side: THREE.DoubleSide,
      uniforms: { map: { value: texture }, show: { value: 0 }, wipe: { value: 1 }, ...light },
      vertexShader: "varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.); }",
      fragmentShader: `uniform sampler2D map; uniform vec2 lamp; uniform float show; varying vec2 vUv; ${LIT}
        void main(){ vec4 t = texture2D(map, vUv); if (t.a * show < .02) discard; vec3 c = t.rgb;
          float x = texture2D(map, vUv + vec2(.0025, 0.)).g - texture2D(map, vUv - vec2(.0025, 0.)).g, y = texture2D(map, vUv + vec2(0., .0025)).g - texture2D(map, vUv - vec2(0., .0025)).g;
          gl_FragColor = vec4(c * lit(vUv, lamp) * (1. + dot(vec2(x, y), normalize(lamp - vUv + .001)) * 2.4), t.a * show); }`,
    }));
    this.mesh.position.z = -0.35;
  }
  static async create(src: string, light: Light): Promise<Shirt> { return new Shirt(await load(src), light); }
  set show(v: number) { this.mesh.material.uniforms.show!.value = v; this.mesh.visible = v > 0.01; }
}

const STEP = 8;
const CELLS = 1024 / STEP;

export class Dots {
  readonly points: THREE.Points<THREE.BufferGeometry, THREE.ShaderMaterial>;
  private readonly done: THREE.BufferAttribute;
  private readonly order: Float32Array;
  /** 0 is all dots, 1 is a finished picture. */
  progress = 1;
  shown = 0;

  constructor(shirt: THREE.Texture, light: Light, font: string, rand: () => number) {
    const picture = Dots.paint(shirt.image as HTMLImageElement, font);
    const alpha = picture.getContext("2d")!.getImageData(0, 0, 1024, 1024).data;
    const [homes, seeds, inks]: [number[], number[], number[]] = [[], [], []];
    const ink = new THREE.Color();
    for (let r = 0; r < CELLS; r++) for (let c = 0; c < CELLS; c++) {
      const [x, y] = [c * STEP + STEP / 2, r * STEP + STEP / 2];
      if (alpha[(y * 1024 + x) * 4 + 3]! < 24) continue;
      homes.push(x / 1024, 1 - y / 1024);
      seeds.push(rand(), rand(), rand(), rand());
      ink.set(INKS[inkOf(Math.floor(rand() * NUMBERED))]).lerp(new THREE.Color("#7f9cff"), 0.25);
      inks.push(ink.r, ink.g, ink.b);
    }
    const n = homes.length / 2;
    // Painted roughly from the collar down, with a ragged edge.
    this.order = Float32Array.from({ length: n }, (_, i) => Math.min(0.98, Math.max(0.02, (0.94 - homes[i * 2 + 1]!) * 1.0 + (seeds[i * 4]! - 0.5) * 0.28 + 0.06)));
    const shape = new THREE.BufferGeometry();
    shape.setAttribute("position", new THREE.Float32BufferAttribute(Array.from({ length: n }, (_, i) => [(homes[i * 2]! - 0.5) * SHIRT, (homes[i * 2 + 1]! - 0.5) * SHIRT, -0.2]).flat(), 3));
    shape.setAttribute("aHome", new THREE.Float32BufferAttribute(homes, 2));
    shape.setAttribute("aSeed", new THREE.Float32BufferAttribute(seeds, 4));
    shape.setAttribute("aInk", new THREE.Float32BufferAttribute(inks, 3));
    this.done = new THREE.BufferAttribute(new Float32Array(n).fill(1), 1).setUsage(THREE.DynamicDrawUsage);
    shape.setAttribute("aDone", this.done);
    const map = new THREE.CanvasTexture(picture);
    map.colorSpace = THREE.SRGBColorSpace;
    this.points = new THREE.Points(shape, new THREE.ShaderMaterial({
      transparent: true, depthWrite: false,
      uniforms: { map: { value: map }, clock: { value: 0 }, high: { value: 800 }, show: { value: 0 }, spread: { value: 1 }, beam: { value: new THREE.Vector3(0, 0, 1) }, ...light },
      vertexShader: `attribute vec2 aHome; attribute vec4 aSeed; attribute vec3 aInk; attribute float aDone; uniform float clock, high, spread; uniform vec3 beam; varying vec2 vHome; varying vec3 vInk; varying float vDone, vSeed;
        void main(){
          float k = aDone * aDone * (3. - 2. * aDone); vHome = aHome; vInk = aInk; vDone = k; vSeed = aSeed.w;
          float a = aSeed.x * 6.2831853 + clock * (.10 + aSeed.z * .16), r = 1.2 + 8.2 * sqrt(aSeed.y);
          vec3 loose = vec3(cos(a) * r * spread - .6 * spread, sin(a * 1.3 + aSeed.w * 6.) * (1.4 + r * .36) + sin(clock * .5 + aSeed.z * 9.) * .35, sin(a) * r * .55 - 1.);
          vec3 p = mix(loose, position, k); p.xy += vec2(sin(k * 3.1416), cos(aSeed.w * 6.28) * sin(k * 3.1416)) * (.9 - aSeed.z) * 1.1; p.z += sin(k * 3.1416) * (1.2 + aSeed.z * 1.6);
          vec4 at = modelViewMatrix * vec4(p, 1.); float unit = length(modelMatrix[0].xyz);
          gl_PointSize = ${(STEP * UNIT).toFixed(5)} * unit * projectionMatrix[1][1] * high * .5 / -at.z * mix(.55 + aSeed.w * 1.1, 1.18, k);
          gl_Position = projectionMatrix * at; vec2 far = (gl_Position.xy / gl_Position.w - beam.xy) * vec2(beam.z, 1.); vInk *= .10 + 2.1 * exp(-dot(far, far) * 2.1); }`,
      fragmentShader: `uniform sampler2D map; uniform vec2 lamp; uniform float show; varying vec2 vHome; varying vec3 vInk; varying float vDone, vSeed; ${LIT}
        void main(){ vec2 p = gl_PointCoord - .5; float corner = mix(.22, .0, vDone); vec2 q = abs(p) - (.5 - corner); float edge = length(max(q, 0.)) - corner; if (vDone < .98 && edge > 0.) discard;
          vec2 at = vHome + vec2(p.x, -p.y) * ${((STEP / 1024) * 1.18).toFixed(6)}; vec4 t = texture2D(map, at);
          vec3 dot_ = vInk * (.35 + vSeed * .9); float a = mix(.9, t.a, smoothstep(.55, 1., vDone));
          gl_FragColor = vec4(mix(dot_, t.rgb * lit(at, lamp), smoothstep(.25, .95, vDone)), a * show); }`,
    }));
    this.points.frustumCulled = false;
    this.points.visible = false;
  }

  /** The picture the dots turn into: our shirt with its three fibs, flat, as an AI would paint it. */
  private static paint(shirt: HTMLImageElement, font: string): HTMLCanvasElement {
    const canvas = document.createElement("canvas");
    canvas.width = canvas.height = 1024;
    const pen = canvas.getContext("2d", { willReadFrequently: true })!;
    pen.drawImage(shirt, 0, 0, 1024, 1024);
    pen.textAlign = "center";
    const [w, h] = [0.845 / UNIT, (0.845 * TALL) / UNIT];
    for (let i = 0; i < NUMBERED; i++) {
      const p = printed(SWAPPED(i));
      const [x, y] = [p.x / UNIT + 512, 512 - p.y / UNIT];
      pen.fillStyle = INKS[inkOf(i)];
      pen.beginPath();
      pen.roundRect(x - w / 2, y - h / 2, w, h, 9);
      pen.fill();
      pen.fillStyle = inkOf(i) === "ice" ? "#10131f" : "#fff";
      pen.font = `800 ${h * 0.6}px ${font}`;
      pen.fillText(i === MADE_UP ? "41" : String(i + 1), x, y + h * 0.215);
    }
    return canvas;
  }

  update(dt: number, clock: number, rush: number): void {
    const u = this.points.material.uniforms;
    u.show!.value = this.shown;
    this.points.visible = this.shown > 0.01;
    if (!this.points.visible) return;
    u.clock!.value = clock;
    const done = this.done.array as Float32Array;
    const ease = 1 - Math.exp(-dt * 2.6 * rush);
    for (let i = 0; i < done.length; i++) {
      const goal = this.order[i]! < this.progress ? 1 : 0;
      const at = done[i]!;
      // Going home is quicker than drifting off.
      done[i] = goal ? Math.min(1, at + (1.02 - at) * ease * 1.6) : Math.max(0, at - (at + 0.02) * ease);
    }
    this.done.needsUpdate = true;
  }
  /** Where the light is on the screen, and how wide the screen is for its height. */
  beam(x: number, y: number, wide: number): void { (this.points.material.uniforms.beam!.value as THREE.Vector3).set(x, y, wide); }
  set high(px: number) { this.points.material.uniforms.high!.value = px; }
  set spread(v: number) { this.points.material.uniforms.spread!.value = v; }
}

/** One shirt: the shop's photo on one side and the try-on on the other. `spot` is where the ring goes, as a share of the picture. No ring when the fib is not in one place. */
export interface Garment { shop: string; ai: string; spot: readonly [number, number] | null }
export const HIGH = 9.4;

export class Turner {
  readonly group = new THREE.Group();
  private readonly skins: THREE.ShaderMaterial[];
  private textures: [THREE.Texture, THREE.Texture][] = [];
  private at = 0;
  private swap = 1;
  private ringed = true;
  shown = 0;

  constructor(light: Light) {
    this.skins = [0, 1].map((side) => new THREE.ShaderMaterial({
      transparent: true, side: THREE.FrontSide,
      uniforms: { was: { value: null }, now: { value: null }, mixed: { value: 1 }, turn: { value: 0 }, lag: { value: 0 }, show: { value: 0 }, clock: { value: 0 }, spot: { value: new THREE.Vector3(0.5, 0.5, 0) }, side: { value: side }, ...light },
      // Two bowed halves that meet at the sides, so the shirt keeps some body when it turns. The hem turns later than the collar.
      vertexShader: `uniform float turn, lag, side; varying vec2 vUv; varying float vFace, vBow;
        void main(){ vUv = uv; float down = 1. - uv.y; float x = (uv.x - .48) * ${((HIGH * 2) / 3).toFixed(4)}, y = position.y; float b = max(0., 1. - pow(abs(uv.x - .48) / .37, 2.)); vBow = (uv.x - .48) / .37;
          float z = .62 * sqrt(b) * smoothstep(0., .16, down); float a = turn + side * 3.14159265 - lag * down * down; float c = cos(a), s = sin(a);
          vec3 p = vec3(c * x + s * z, y, -s * x + c * z); vFace = c - s * vBow * .55; gl_Position = projectionMatrix * modelViewMatrix * vec4(p, 1.); }`,
      fragmentShader: `uniform sampler2D was, now; uniform float mixed, show, clock; uniform vec2 lamp; uniform vec3 spot; varying vec2 vUv; varying float vFace, vBow; ${LIT}
        void main(){ vec4 t = mix(texture2D(was, vUv), texture2D(now, vUv), mixed); if (t.a * show < .3) discard;
          vec3 c = t.rgb * (lit(vUv, lamp) * .55 + vec3(.40, .43, .52)) * mix(.42, 1.06, smoothstep(-.1, 1., vFace));
          vec2 d = (vUv - spot.xy) * vec2(.6667, 1.); float r = length(d); float beat = .5 + .5 * sin(clock * 4.); float ring = smoothstep(.0065, .003, abs(r - .085 - beat * .006)); float far = fract(clock * .55); ring += smoothstep(.006, .0, abs(r - .085 - far * .10)) * (1. - far) * .7;
          c = mix(c, vec3(2.6, .22, .10), clamp(ring, 0., 1.) * spot.z);
          gl_FragColor = vec4(c, smoothstep(.3, .75, t.a) * show); }`,
    }));
    for (const skin of this.skins) { const half = new THREE.Mesh(new THREE.PlaneGeometry((HIGH * 2) / 3, HIGH, 40, 48), skin); half.frustumCulled = false; this.group.add(half); }
    this.group.visible = false;
  }

  async load(garments: readonly Garment[]): Promise<void> {
    this.textures = await Promise.all(garments.map((g) => Promise.all([load(g.shop), load(g.ai)])));
    this.skins.forEach((s, side) => { s.uniforms.was!.value = s.uniforms.now!.value = this.textures[0]![side]; });
  }

  wear(n: number, spot: Garment["spot"]): void {
    if (!this.textures[n] || n === this.at) return this.look(spot);
    this.skins.forEach((s, side) => { s.uniforms.was!.value = this.textures[this.at]![side]; s.uniforms.now!.value = this.textures[n]![side]; });
    this.at = n;
    this.swap = 0;
    this.look(spot);
  }
  private look(spot: Garment["spot"]): void { this.ringed = spot !== null; if (!spot) return; const [x, y] = spot; const at = this.skins[1]!.uniforms.spot!.value as THREE.Vector3; at.x = x; at.y = 1 - y; }

  update(dt: number, clock: number, turn: number, lag: number): void {
    this.group.visible = this.shown > 0.01;
    if (!this.group.visible) return;
    this.swap = Math.min(1, this.swap + dt / 0.35);
    // The ring only shows while the try-on faces us.
    const facing = THREE.MathUtils.smoothstep(-Math.cos(turn), 0.6, 0.98) * (this.swap >= 1 && this.ringed ? 1 : 0);
    for (const { uniforms: u } of this.skins) { u.mixed!.value = this.swap; u.turn!.value = turn; u.lag!.value = lag; u.show!.value = this.shown; u.clock!.value = clock; }
    const spot = this.skins[1]!.uniforms.spot!.value as THREE.Vector3;
    spot.z += (facing - spot.z) * (1 - Math.exp(-dt * 7));
  }
}
