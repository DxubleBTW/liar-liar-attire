/** 100 glossy squares in one draw call. Each has two faces and turns over to show something new. */
import * as THREE from "three";
import { RoundedBoxGeometry } from "three/addons/geometries/RoundedBoxGeometry.js";
import { FIELD, INKS, inkOf, NUMBERED } from "./forms";

export const GLYPH = { made: 41, tick: 50, mark: 51, ask: 52, cross: 53, blank: 63 } as const;
/** Colors that only appear on squares with a result. */
export const TONES = { good: "#0fb468", note: "#139fe8", ask: "#d61ca8", bad: "#ff3b26", dark: "#1a2140" } as const;
const GRID = 8;
export const TALL = 0.9;

/** All numbers and signs, white on black, 8 by 8. */
function drawGlyphs(font: string): THREE.CanvasTexture {
  const side = 256;
  const canvas = document.createElement("canvas");
  canvas.width = canvas.height = side * GRID;
  const pen = canvas.getContext("2d")!;
  pen.fillStyle = "#000";
  pen.fillRect(0, 0, canvas.width, canvas.height);
  pen.fillStyle = pen.strokeStyle = "#fff";
  pen.textAlign = "center";
  pen.textBaseline = "alphabetic";
  pen.lineCap = pen.lineJoin = "round";
  const at = (glyph: number): [number, number] => [(glyph % GRID) * side + side / 2, Math.floor(glyph / GRID) * side + side / 2];
  for (const n of [...Array.from({ length: 30 }, (_, i) => i + 1), GLYPH.made]) {
    const [x, y] = at(n);
    pen.font = `800 148px ${font}`;
    pen.fillText(String(n), x, y + 53);
  }
  pen.font = `800 170px ${font}`;
  for (const [glyph, sign] of [[GLYPH.mark, "!"], [GLYPH.ask, "?"]] as const) pen.fillText(sign, at(glyph)[0], at(glyph)[1] + 60);
  pen.lineWidth = 26;
  const stroke = (glyph: number, lines: readonly (readonly [number, number][])[]): void => {
    const [x, y] = at(glyph);
    for (const line of lines) { pen.beginPath(); line.forEach(([dx, dy], i) => (i ? pen.lineTo(x + dx, y + dy) : pen.moveTo(x + dx, y + dy))); pen.stroke(); }
  };
  stroke(GLYPH.tick, [[[-54, 4], [-14, 44], [58, -42]]]);
  stroke(GLYPH.cross, [[[-42, -42], [42, 42]], [[42, -42], [-42, 42]]]);
  const texture = new THREE.CanvasTexture(canvas);
  texture.anisotropy = 8;
  return texture;
}

export interface Face { glyph: number; color: string }

export class Tiles {
  readonly mesh: THREE.InstancedMesh;
  private readonly glyphs = new THREE.InstancedBufferAttribute(new Float32Array(FIELD * 2), 2);
  private readonly front = new THREE.InstancedBufferAttribute(new Float32Array(FIELD * 3), 3);
  private readonly back = new THREE.InstancedBufferAttribute(new Float32Array(FIELD * 3), 3);
  /** x: how bright, y: how hot. */
  private readonly glow = new THREE.InstancedBufferAttribute(new Float32Array(FIELD * 2), 2);
  private readonly faces: { shown: Face; turns: number; angle: number; speed: number }[];
  private readonly matrix = new THREE.Matrix4();
  private readonly size = new THREE.Vector3();
  private readonly turned = new THREE.Quaternion();
  private readonly flip = new THREE.Quaternion();
  private readonly ink = new THREE.Color();
  private readonly texture: THREE.CanvasTexture;

  constructor(font: string) {
    this.texture = drawGlyphs(font);
    const shape = new RoundedBoxGeometry(1, TALL, 0.24, 4, 0.1);
    for (const [name, data] of [["aGlyph", this.glyphs], ["aFront", this.front], ["aBack", this.back], ["aGlow", this.glow]] as const) shape.setAttribute(name, data.setUsage(THREE.DynamicDrawUsage));
    const skin = new THREE.MeshPhysicalMaterial({ roughness: 0.3, clearcoat: 1, clearcoatRoughness: 0.1 });
    skin.onBeforeCompile = (shader) => {
      shader.uniforms.glyphMap = { value: this.texture };
      shader.vertexShader = shader.vertexShader
        .replace("#include <common>", "#include <common>\nattribute vec2 aGlyph, aGlow; attribute vec3 aFront, aBack; varying vec2 vAt, vGlow; flat varying vec2 vGlyph; varying vec3 vFront, vBack, vSide;")
        .replace("#include <begin_vertex>", "#include <begin_vertex>\nvAt = uv; vGlow = aGlow; vGlyph = aGlyph; vFront = aFront; vBack = aBack; vSide = normal;");
      shader.fragmentShader = shader.fragmentShader
        .replace("#include <common>", "#include <common>\nuniform sampler2D glyphMap; varying vec2 vAt, vGlow; flat varying vec2 vGlyph; varying vec3 vFront, vBack, vSide;")
        .replace("#include <color_fragment>", `
          bool away = vSide.z < 0.; vec3 ink = away ? vBack : vFront; float g = away ? vGlyph.y : vGlyph.x;
          vec2 cell = vec2(mod(g, ${GRID}.), ${GRID - 1}. - floor(g / ${GRID}.));
          float on = step(.72, abs(vSide.z)) * texture2D(glyphMap, (cell + vAt) / ${GRID}.).r;
          vec3 print = dot(ink, vec3(.3, .6, .1)) > .55 ? vec3(.006, .008, .02) : vec3(1.);
          diffuseColor.rgb = mix(ink, print, on) * vGlow.x;`)
        .replace("#include <emissivemap_fragment>", "#include <emissivemap_fragment>\ntotalEmissiveRadiance += diffuseColor.rgb * .09 + vec3(2.3, .16, .07) * vGlow.y * (1. - on * .75);");
    };
    this.mesh = new THREE.InstancedMesh(shape, skin, FIELD);
    this.mesh.frustumCulled = false;
    this.mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.faces = Array.from({ length: FIELD }, (_, i) => ({ shown: Tiles.own(i), turns: 0, angle: 0, speed: 0 }));
    this.faces.forEach((f, i) => { this.write(i, 0, f.shown); this.write(i, 1, f.shown); });
  }

  /** What a square shows when nothing has happened to it. */
  static own(i: number): Face { return { glyph: i < NUMBERED ? i + 1 : GLYPH.blank, color: INKS[inkOf(i)] }; }

  private write(i: number, side: number, face: Face): void {
    this.glyphs.setComponent(i, side, face.glyph);
    this.glyphs.needsUpdate = true;
    this.ink.set(face.color);
    const data = side ? this.back : this.front;
    data.setXYZ(i, this.ink.r, this.ink.g, this.ink.b);
    data.needsUpdate = true;
  }

  /** Turns the square over if it does not show this face yet. */
  show(i: number, face: Face, still: boolean): void {
    const f = this.faces[i]!;
    if (f.shown.glyph === face.glyph && f.shown.color === face.color) return;
    f.shown = face;
    if (still) { this.write(i, 0, face); this.write(i, 1, face); return; }
    f.turns += 1;
    this.write(i, f.turns % 2, face);
  }

  /** One full turn, for fun. */
  whirl(i: number): void { const f = this.faces[i]!; this.write(i, 1 - (f.turns % 2), f.shown); f.turns += 2; }

  place(i: number, at: THREE.Vector3, q: THREE.Quaternion, scale: number, bright: number, hot: number, dt: number): void {
    const f = this.faces[i]!;
    const goal = f.turns * Math.PI;
    f.speed += (90 * (goal - f.angle) - 13 * f.speed) * dt;
    f.angle += f.speed * dt;
    // Once it has settled, both faces are the same, so it may tumble again.
    if (f.turns && Math.abs(goal - f.angle) < 0.03 && Math.abs(f.speed) < 0.1) {
      if (f.turns % 2) this.write(i, 0, f.shown); else this.write(i, 1, f.shown);
      f.turns = 0; f.angle = 0; f.speed = 0;
      this.write(i, 0, f.shown);
    }
    this.flip.setFromAxisAngle(THREE.Object3D.DEFAULT_UP, f.angle);
    this.turned.copy(q).multiply(this.flip);
    this.mesh.setMatrixAt(i, this.matrix.compose(at, this.turned, this.size.setScalar(Math.max(1e-4, scale))));
    this.glow.setXY(i, bright, hot);
  }

  commit(): void { this.mesh.instanceMatrix.needsUpdate = true; this.glow.needsUpdate = true; }
  dispose(): void { this.texture.dispose(); this.mesh.dispose(); }
}
