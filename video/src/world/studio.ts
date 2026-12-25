import {
  AdditiveBlending, CanvasTexture, Color, DirectionalLight, FloatType, HalfFloatType, HemisphereLight, Mesh, MeshStandardMaterial, OrthographicCamera, PCFShadowMap,
  PerspectiveCamera, PlaneGeometry, PMREMGenerator, Scene, ShaderMaterial, SRGBColorSpace, Texture, Vector3, WebGLRenderer, WebGLRenderTarget,
} from "three";
import { RoomEnvironment } from "three/examples/jsm/environments/RoomEnvironment.js";
import { random } from "../lib/ease";

/** One unit is one centimeter. At depth 0 a centimeter is 10 pixels of the 1920 by 1080 picture. */
export const W = 1920, H = 1080, CM = 10, FOV = 24;
export const FAR = H / 2 / CM / Math.tan((FOV * Math.PI) / 360);
export const WALL = -26;

/** Where something is, in pixels of the picture and a depth. `f` keeps its size right at that depth. */
export const at = (px: number, py: number, z = 0) => { const f = (FAR - z) / FAR; return { x: ((px - W / 2) / CM) * f, y: ((H / 2 - py) / CM) * f, z, f }; };

export interface Cam { x: number; y: number; zoom: number; yaw: number; pitch: number }
export const STILL: Cam = { x: 0, y: 0, zoom: 1, yaw: 0, pitch: 0 };

const plane = new PlaneGeometry(2, 2);
const vertexShader = "varying vec2 v; void main(){ v = uv; gl_Position = vec4(position.xy, 0., 1.); }";

/** A room with its lights. Every picture is the average of many quick ones with a slightly different camera, sun and sky. */
export class Room {
  scene = new Scene();
  camera = new PerspectiveCamera(FOV, W / H, 20, 900);
  sun = new DirectionalLight("#fff7ee", 2.15);
  sky = new DirectionalLight("#f0f4ff", 2.75);
  wall: Mesh<PlaneGeometry, MeshStandardMaterial>;
  cam: Cam = { ...STILL };
  /** Where the sun comes from. */
  from = new Vector3(-0.52, 0.62, 0.8);
  constructor(color: string, env: Texture) {
    this.scene.environment = env;
    this.scene.environmentIntensity = 0;
    this.scene.add(new HemisphereLight("#ffffff", "#e6e9f8", 0.62), this.sun, this.sun.target, this.sky, this.sky.target);
    for (const [l, size] of [[this.sun, 2048], [this.sky, 512]] as const) {
      l.castShadow = true;
      l.shadow.mapSize.set(size, size);
      l.shadow.normalBias = 0.12;
      l.shadow.bias = -0.0004;
      l.shadow.radius = size > 1000 ? 2 : 5;
      Object.assign(l.shadow.camera, { left: -150, right: 150, top: 110, bottom: -110, near: 10, far: 700 });
    }
    this.wall = new Mesh(new PlaneGeometry(1200, 900), new MeshStandardMaterial({ color, roughness: 1 }));
    this.wall.position.z = WALL;
    this.wall.receiveShadow = true;
    this.scene.add(this.wall);
  }
}

const half = (i: number, base: number) => { let f = 1, r = 0; while (i > 0) { f /= base; r += f * (i % base); i = Math.floor(i / base); } return r; };

export class Studio {
  canvas = document.createElement("canvas");
  gl: WebGLRenderer;
  env: Texture;
  private flat = new OrthographicCamera(-1, 1, 1, -1, 0, 1);
  private add = new ShaderMaterial({ uniforms: { t: { value: null }, k: { value: 1 } }, vertexShader, fragmentShader: "uniform sampler2D t; uniform float k; varying vec2 v; void main(){ gl_FragColor = vec4(min(texture2D(t, v).rgb, vec3(4.)) * k, 1.); }", blending: AdditiveBlending, depthTest: false, depthWrite: false, transparent: true });
  private show = new ShaderMaterial({
    uniforms: { t: { value: null }, seed: { value: 0 }, edge: { value: 0 } }, vertexShader, depthTest: false, depthWrite: false,
    fragmentShader: `uniform sampler2D t; uniform float seed, edge; varying vec2 v;
      float h(vec2 p){ return fract(sin(dot(p, vec2(12.9898, 78.233)) + seed) * 43758.5453); }
      void main(){ vec3 c = texture2D(t, v).rgb;
        c *= 1. - edge * smoothstep(.35, .95, length((v - .5) * vec2(1.25, 1.)));
        c = mix(c, .82 + .18 * (1. - exp(-(c - .82) / .18)), step(.82, c));
        c = mix(c * 12.92, 1.055 * pow(max(c, vec3(1e-5)), vec3(1. / 2.4)) - .055, step(.0031308, c));
        gl_FragColor = vec4(c + (h(gl_FragCoord.xy) - .5) * .012, 1.); }`,
  });
  private one: WebGLRenderTarget; private sum: WebGLRenderTarget;
  private quad = new Mesh<PlaneGeometry, ShaderMaterial>(plane, this.add); private stage = new Scene();
  private size = [0, 0];

  constructor() {
    this.gl = new WebGLRenderer({ canvas: this.canvas, antialias: false, preserveDrawingBuffer: true, powerPreference: "high-performance" });
    this.gl.shadowMap.enabled = true;
    this.gl.shadowMap.type = PCFShadowMap;
    this.gl.autoClear = false;
    this.env = new PMREMGenerator(this.gl).fromScene(new RoomEnvironment(), 0.03).texture;
    this.one = new WebGLRenderTarget(4, 4, { type: HalfFloatType });
    this.sum = new WebGLRenderTarget(4, 4, { type: FloatType, depthBuffer: false });
    this.quad.frustumCulled = false;
    this.stage.add(this.quad);
  }
  name() { const g = this.gl.getContext(), x = g.getExtension("WEBGL_debug_renderer_info"); return x ? String(g.getParameter(x.UNMASKED_RENDERER_WEBGL)) : "?"; }

  /** Draws `room`. `move` puts everything in its place for a moment `t`, and is asked for a few moments inside the frame. */
  draw(room: Room, { t = 0, shutter = 0, samples = 24, moments = 14, w = W, h = H, edge = 0.1, seed = 0, move }: { t?: number; shutter?: number; samples?: number; moments?: number; w?: number; h?: number; edge?: number; seed?: number; move?: (t: number) => void }) {
    if (this.size[0] !== w || this.size[1] !== h) { this.size = [w, h]; this.gl.setPixelRatio(1); this.gl.setSize(w, h, false); this.one.setSize(w, h); this.sum.setSize(w, h); }
    const { camera: c, sun, sky } = room, n = samples, steps = Math.min(moments, n);
    this.gl.setRenderTarget(this.sum); this.gl.setClearColor("#000000", 0); this.gl.clear();
    const aim = new Vector3(), side = new Vector3(), up = new Vector3(), d = new Vector3();
    let shown = -1;
    for (let i = 0; i < n; i++) {
      const m = Math.floor((i * steps) / n);
      if (m !== shown) { shown = m; move?.(t + ((m + 0.5) / steps - 0.5) * shutter); }
      // The camera looks at a point at depth 0 and moves a part of a pixel.
      const v = room.cam, r = FAR / v.zoom;
      c.aspect = w / h;
      aim.set(v.x, v.y, 0);
      c.position.set(v.x + Math.sin(v.yaw) * Math.cos(v.pitch) * r, v.y + Math.sin(v.pitch) * r, Math.cos(v.yaw) * Math.cos(v.pitch) * r);
      c.lookAt(aim);
      c.setViewOffset(w, h, half(i + 1, 2) - 0.5, half(i + 1, 3) - 0.5, w, h);
      c.updateProjectionMatrix();
      // The sun is a round window, so shadows get softer with distance.
      side.set(0, 1, 0).cross(room.from).normalize(); up.copy(room.from).cross(side).normalize();
      const a = half(i + 1, 5) * Math.PI * 2, q = Math.sqrt((i + 0.5) / n) * 0.17;
      d.copy(room.from).normalize().addScaledVector(side, Math.cos(a) * q).addScaledVector(up, Math.sin(a) * q).normalize();
      sun.target.position.copy(aim); sun.position.copy(aim).addScaledVector(d, 330);
      // The sky is a light from every side in turn. What stands close together gets darker.
      const y = half(i + 1, 7) * Math.PI * 2, z = half(i + 1, 3) * 0.94 + 0.06, s = Math.sqrt(1 - z * z);
      d.set(Math.cos(y) * s, Math.sin(y) * s * 0.9 + 0.12, z).normalize();
      sky.target.position.copy(aim); sky.position.copy(aim).addScaledVector(d, 330);
      this.gl.setRenderTarget(this.one); this.gl.setClearColor("#000000", 1); this.gl.clear();
      this.gl.render(room.scene, c);
      this.pass(this.add, this.one.texture, this.sum, () => { this.add.uniforms.k!.value = 1 / n; });
    }
    c.clearViewOffset();
    this.pass(this.show, this.sum.texture, null, () => { this.show.uniforms.seed!.value = (seed % 97) * 1.7; this.show.uniforms.edge!.value = edge; });
  }
  private pass(m: ShaderMaterial, t: Texture, to: WebGLRenderTarget | null, set: () => void) {
    this.quad.material = m; m.uniforms.t!.value = t; set();
    this.gl.setRenderTarget(to); this.gl.render(this.stage, this.flat);
  }
  /** A still picture of a room, to print on something. */
  photo(room: Room, w: number, h: number, samples = 20): CanvasTexture {
    this.draw(room, { w, h, samples, edge: 0 });
    const c = document.createElement("canvas"); c.width = w; c.height = h;
    c.getContext("2d")!.drawImage(this.canvas, 0, 0);
    const t = new CanvasTexture(c); t.colorSpace = SRGBColorSpace; t.anisotropy = 8; return t;
  }
}
export const shade = (hex: string, k: number) => { const c = new Color(hex); return k < 0 ? c.lerp(new Color("#000000"), -k) : c.lerp(new Color("#ffffff"), k); };
export const noise = random;
