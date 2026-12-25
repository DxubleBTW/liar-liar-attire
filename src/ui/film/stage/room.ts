/** The dark room around the squares: light that follows the pointer, a mirror floor, and the picture's last pass. */
import * as THREE from "three";
import { Reflector } from "three/addons/objects/Reflector.js";
import { EffectComposer } from "three/addons/postprocessing/EffectComposer.js";
import { RenderPass } from "three/addons/postprocessing/RenderPass.js";
import { ShaderPass } from "three/addons/postprocessing/ShaderPass.js";
import { UnrealBloomPass } from "three/addons/postprocessing/UnrealBloomPass.js";

/** Near the light, further away, and the corners. */
export type Tint = readonly [near: string, far: string, corner: string];
/** How the picture breaks and comes back when the scene changes. */
export const BREAK = { squares: 0, curtain: 1, mosaic: 2, slices: 3, sway: 4, ring: 5, drop: 6 } as const;
export type Break = keyof typeof BREAK;
export const FLOOR = -4.15;
const RIPPLES = 6;

const SCREEN = "varying vec2 vUv; void main(){ vUv = uv; gl_Position = vec4(position.xy, 1., 1.); }";

const FLOOR_SHADER = {
  name: "Floor",
  uniforms: {
    color: { value: null }, tDiffuse: { value: null }, textureMatrix: { value: null },
    clock: { value: 0 }, strength: { value: 1 },
    rings: { value: Array.from({ length: RIPPLES }, () => new THREE.Vector4(0, 0, 99, 0)) },
  },
  vertexShader: `uniform mat4 textureMatrix; varying vec4 vAt; varying vec3 vWorld;
    void main(){ vAt = textureMatrix * vec4(position, 1.); vWorld = (modelMatrix * vec4(position, 1.)).xyz; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.); }`,
  fragmentShader: `uniform sampler2D tDiffuse; uniform float clock, strength; uniform vec4 rings[${RIPPLES}]; uniform vec3 color; varying vec4 vAt; varying vec3 vWorld;
    void main(){
      vec2 p = vWorld.xz; vec2 push = vec2(sin(p.y * 1.9 + clock * .8) + sin(p.x * 1.3 - clock * .6), cos(p.x * 1.7 + clock * .7) + sin(p.y * 2.3 - clock)) * .0016;
      float crest = 0.;
      for (int i = 0; i < ${RIPPLES}; i++) { vec2 d = p - rings[i].xy; float r = length(d) + 1e-4, front = r - rings[i].z * 6.5; float h = sin(front * 3.2) * exp(-abs(front) * .85) * exp(-rings[i].z * 1.35) * rings[i].w; push += d / r * h * .03; crest += abs(h); }
      vec2 at = vAt.xy / vAt.w + push; float away = smoothstep(-34., 5., p.y) * smoothstep(17., 3., p.y) ; 
      vec3 c = texture2D(tDiffuse, at).rgb * .5 + texture2D(tDiffuse, at + vec2(.004, .009)).rgb * .25 + texture2D(tDiffuse, at - vec2(.004, -.014)).rgb * .25;
      gl_FragColor = vec4(c * .62 + color * crest * .22, away * strength * smoothstep(26., 6., abs(p.x)));
    }`,
};

const LAST_SHADER = {
  uniforms: { tDiffuse: { value: null }, wave: { value: 1 }, kind: { value: 0 }, toward: { value: 1 }, size: { value: new THREE.Vector2(1, 1) }, clock: { value: 0 }, light: { value: new THREE.Color("#6f8dff") } },
  vertexShader: "varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.); }",
  // On a change of scene the picture breaks in one of seven ways and comes together again.
  fragmentShader: `uniform sampler2D tDiffuse; uniform float wave, toward, clock; uniform int kind; uniform vec2 size; uniform vec3 light; varying vec2 vUv;
    float hash(vec2 p){ return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
    void main(){
      vec2 uv = vUv; float gap = 0., lift = 0., shade = 1., split = 0., dip = sin(clamp(wave, 0., 1.) * 3.14159265); float wide = size.x / size.y;
      if (wave >= 1.) {}
      else if (kind == 1) { // A curtain folds up in the middle and is pulled to both sides.
        float t = clamp(wave * 1.65 - abs(vUv.x - .5) * 1.3, 0., 1.), up = sin(t * 3.14159265), fold = vUv.x * 6.2831853 * 6. * wide;
        uv += vec2(sin(fold) * .02 / wide * 1.8, cos(fold) * .012) * up; shade = 1. - up * (.52 - .4 * cos(fold)); lift = up * .05 * max(0., cos(fold));
      } else if (kind == 2) { // Blocks that get coarse, then fine.
        vec2 big = floor(vUv * vec2(wide, 1.) * 5.); float t = clamp(wave * 1.5 - hash(big) * .5, 0., 1.), rough = floor(sin(t * 3.14159265) * 4.99);
        if (rough > 0.) { vec2 grid = vec2(wide, 1.) * 128. / pow(2., rough); uv = (floor(vUv * grid) + .5) / grid; vec2 in_ = abs(fract(vUv * grid) - .5); gap = smoothstep(.43, .5, max(in_.x, in_.y)) * .4; }
      } else if (kind == 3) { // Slices slip sideways, as if the picture were misprinted.
        float beat = floor(wave * 11.), row = floor(vUv.y * 9. + hash(vec2(beat, 2.)) * 3.), thin = floor(vUv.y * 46.);
        float slip = (hash(vec2(row, beat)) - .5) * step(.35, hash(vec2(row, beat + 5.))) + (hash(vec2(thin, beat)) - .5) * .5 * step(.82, hash(vec2(thin, beat + 9.)));
        uv.x += slip * .16 * dip; split = .012 * dip * (.4 + abs(slip) * 2.);
      } else if (kind == 4) { // One wave runs through the cloth.
        float x = (toward > 0. ? vUv.x : 1. - vUv.x) + vUv.y * .22, far = x - (wave * 1.9 - .35), g = exp(-far * far * 15.) * min(1., dip * 3.);
        uv += vec2(sin(far * 21.) * .035, cos(far * 17.) * .03) * g; shade = 1. + g * .55 * cos(far * 21.); lift = g * .06;
      } else if (kind == 5) { // A ring spreads from the squares.
        vec2 d = (vUv - vec2(.68, .52)) * vec2(wide, 1.); float r = length(d) + 1e-4, far = r - wave * 1.75, g = exp(-far * far * 46.) * (1. - wave * .55) * min(1., wave * 9.);
        uv -= d / r / vec2(wide, 1.) * g * .085; lift = g * .26; split = g * .007;
      } else if (kind == 6) { // Columns drop and bounce.
        float n = floor(8. * wide), id = floor(vUv.x * n), t = clamp(wave * 1.7 - hash(vec2(id, 4.)) * .35 - id / n * .3, 0., 1.);
        float off = abs(cos(t * 3.14159265 * 2.5)) * pow(1. - t, 2.) * .3 * smoothstep(0., .16, t); uv.y -= off; float in_ = abs(fract(vUv.x * n) - .5);
        gap = max(smoothstep(.0, -.004, uv.y), smoothstep(.46, .5, in_) * min(1., off * 14.)); lift = off * .25;
      } else {
        float cell = max(size.x, size.y) / 15.; vec2 grid = size / cell, id = floor(vUv * grid), in_ = fract(vUv * grid) - .5;
        float along = (id.x / grid.x * .55 + (toward > 0. ? 1. - id.y / grid.y : id.y / grid.y) * .45);
        float t = clamp((wave * 1.75 - along * .75 - hash(id) * .22) * 1.55, 0., 1.), up = sin(t * 3.14159265); up *= up;
        float half_ = .5 - .085 * up; vec2 q = abs(in_) - half_ + .09 * up; float edge = length(max(q, 0.)) + min(max(q.x, q.y), 0.) - .09 * up;
        gap = up > .002 ? smoothstep(-.012, .012, edge) * min(1., up * 6.) : 0.;
        float turn = (hash(id + 7.) - .5) * .5 * up; in_ = mat2(cos(turn), -sin(turn), sin(turn), cos(turn)) * in_;
        uv = (id + .5 + in_ * (1. - .34 * up) ) / grid + vec2(0., toward * .05 * up * (hash(id + 3.) + .4));
        lift = up * (.10 + .22 * hash(id + 11.)) * smoothstep(-.09, -.01, edge);
      }
      vec3 c = texture2D(tDiffuse, clamp(uv, .001, .999)).rgb;
      if (split > 0.) { c.r = texture2D(tDiffuse, clamp(uv + vec2(split, 0.), .001, .999)).r; c.b = texture2D(tDiffuse, clamp(uv - vec2(split, 0.), .001, .999)).b; }
      c *= shade; c += light * lift; c *= 1. - gap * .94;
      vec2 v = vUv - .5; c *= 1. - dot(v, v) * .55;
      gl_FragColor = vec4(c, 1.);
      #include <tonemapping_fragment>
      #include <colorspace_fragment>
      gl_FragColor.rgb += (hash(vUv * size + fract(clock)) - .5) / 160.;
    }`,
};

export class Room {
  readonly scene = new THREE.Scene();
  readonly camera = new THREE.PerspectiveCamera(32, 1, 0.5, 90);
  readonly renderer: THREE.WebGLRenderer;
  /** Where the pointer's light is, as a share of the screen from the bottom left. */
  readonly lamp = new THREE.Vector2(0.6, 0.55);
  private readonly sky: THREE.ShaderMaterial;
  private readonly floor: Reflector;
  private readonly composer: EffectComposer;
  private readonly bloom: UnrealBloomPass;
  private readonly last: ShaderPass;
  private readonly tint: [THREE.Color, THREE.Color, THREE.Color];
  private readonly goal: [THREE.Color, THREE.Color, THREE.Color];
  private ring = 0;
  private sharpness = Math.min(1.75, window.devicePixelRatio);
  private slow = 0;
  private readonly calm: boolean;

  constructor(canvas: HTMLCanvasElement, tint: Tint, calm: boolean) {
    this.calm = calm;
    this.renderer = new THREE.WebGLRenderer({ canvas, antialias: false, powerPreference: "high-performance" });
    this.renderer.toneMapping = THREE.NeutralToneMapping;
    this.tint = tint.map((c) => new THREE.Color(c)) as typeof this.tint;
    this.goal = tint.map((c) => new THREE.Color(c)) as typeof this.goal;
    this.sky = new THREE.ShaderMaterial({
      depthTest: false, depthWrite: false,
      uniforms: { lamp: { value: this.lamp }, wide: { value: 1 }, near: { value: this.tint[0] }, far: { value: this.tint[1] }, corner: { value: this.tint[2] }, horizon: { value: 0.5 } },
      vertexShader: SCREEN,
      fragmentShader: `uniform vec2 lamp; uniform float wide, horizon; uniform vec3 near, far, corner; varying vec2 vUv;
        void main(){ vec2 d = (vUv - lamp) * vec2(wide, 1.); float r2 = dot(d, d); vec3 c = mix(corner, far, exp(-r2 * 2.1)); c = mix(c, near, exp(-r2 * 7.5) * .86);
          float band = exp(-abs(vUv.y - horizon) * 13.) * exp(-d.x * d.x * 1.4); c += near * band * .34; gl_FragColor = vec4(c, 1.); }`,
    });
    const back = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), this.sky);
    back.frustumCulled = false;
    back.renderOrder = -10;
    this.floor = new Reflector(new THREE.PlaneGeometry(90, 60), { shader: FLOOR_SHADER, textureWidth: 640, textureHeight: 400, clipBias: 0.002, multisample: 0, color: "#9db7ff" });
    this.floor.rotation.x = -Math.PI / 2;
    this.floor.position.set(0, FLOOR, -14);
    this.floor.renderOrder = -5;
    const mirror = this.floor.material as THREE.ShaderMaterial;
    mirror.transparent = true;
    mirror.depthWrite = false;
    this.scene.add(back, this.floor);

    this.composer = new EffectComposer(this.renderer, new THREE.WebGLRenderTarget(1, 1, { type: THREE.HalfFloatType, samples: 4 }));
    this.bloom = new UnrealBloomPass(new THREE.Vector2(1, 1), 0.34, 0.55, 0.92);
    this.last = new ShaderPass(LAST_SHADER);
    this.composer.addPass(new RenderPass(this.scene, this.camera));
    this.composer.addPass(this.bloom);
    this.composer.addPass(this.last);
  }

  resize(width: number, height: number): void {
    this.renderer.setPixelRatio(this.sharpness);
    this.renderer.setSize(width, height, false);
    this.composer.setPixelRatio(this.sharpness);
    this.composer.setSize(width, height);
    this.floor.getRenderTarget().setSize(Math.round(width * 0.5), Math.round(height * 0.5));
    this.camera.aspect = width / height;
    this.camera.updateProjectionMatrix();
    this.sky.uniforms.wide!.value = width / height;
    this.last.uniforms.size!.value.set(width, height);
  }

  /** Changes the color of the room, and breaks the picture on the way. */
  change(tint: Tint, toward: number, how: Break): void {
    tint.forEach((c, i) => this.goal[i as 0].set(c));
    if (this.calm) return;
    this.last.uniforms.wave!.value = 0;
    this.last.uniforms.toward!.value = toward;
    this.last.uniforms.kind!.value = BREAK[how];
    this.last.uniforms.light!.value.set(tint[0]).multiplyScalar(2.2);
  }

  /** A ring on the floor, as if something fell into water. */
  ripple(x: number, z: number, force = 1): void {
    if (this.calm) return;
    const rings = (this.floor.material as THREE.ShaderMaterial).uniforms.rings!.value as THREE.Vector4[];
    rings[this.ring++ % RIPPLES]!.set(x, z, 0, force);
  }

  draw(dt: number, clock: number, mirror: number): void {
    const ease = this.calm ? 1 : 1 - Math.exp(-dt * 3.2);
    this.tint.forEach((c, i) => c.lerp(this.goal[i]!, ease));
    const floor = (this.floor.material as THREE.ShaderMaterial).uniforms;
    floor.clock!.value = clock;
    floor.strength!.value += (mirror - floor.strength!.value) * ease;
    for (const r of floor.rings!.value as THREE.Vector4[]) r.z += dt;
    const { wave } = this.last.uniforms;
    wave!.value = Math.min(1, wave!.value + dt);
    this.last.uniforms.clock!.value = clock;
    // The far edge of the floor, on the screen.
    const far = new THREE.Vector3(0, FLOOR, -40).project(this.camera);
    this.sky.uniforms.horizon!.value = far.y * 0.5 + 0.5;
    this.composer.render(dt);
  }

  /** Lowers the sharpness on slower computers. Returns true when the size has to be set again. */
  keepUp(dt: number): boolean {
    this.slow = this.slow * 0.96 + (dt > 0.024 ? 0.04 : 0);
    if (this.slow < 0.6 || this.sharpness <= 0.8) return false;
    this.slow = 0;
    this.sharpness = Math.max(0.8, this.sharpness * 0.78);
    this.bloom.enabled = this.sharpness > 0.95;
    return true;
  }

  dispose(): void {
    this.floor.dispose();
    this.composer.dispose();
    this.bloom.dispose();
    this.scene.traverse((o) => { if (o instanceof THREE.Mesh || o instanceof THREE.Points) { o.geometry.dispose(); for (const m of [o.material].flat() as THREE.Material[]) m.dispose(); } });
    this.renderer.dispose();
  }
}
