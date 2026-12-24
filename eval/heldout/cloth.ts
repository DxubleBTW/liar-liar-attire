import { clamp, type Raster } from "../../src/core/image/raster";
import { BODY, CANVAS } from "../../src/core/shirt/design";
import { covered, strapX, type Scene } from "./scene";
import type { Film, Point } from "./print";

interface Vertex extends Point {
  u: number; v: number; z: number;
  diffuse: number; specular: number;
}
const step = 10;
const columns = CANVAS.width / step + 1;
const rows = 1600 / step + 1;

// Loft cross sections between shoulders, chest, waist and hips. The sleeves hang
// separately from the front panel. A short diagonal wave bunches up near the waist.
function surface(s: Scene, film: Film, u: number, v: number) {
  const t = (u - BODY.center) / 390;
  const a = Math.min(1, Math.abs(t));
  const chest = Math.exp(-(((v - 405) / 255) ** 2));
  const waist = Math.exp(-(((v - 934) / 251) ** 2));
  const approach = clamp((v - 115) / 390, 0, 1);
  const fullness = .975 + .044 * chest - (.076 - (s.drape - 1) * .42) * waist;
  const sleeve = Math.max(0, Math.abs(t) - 1);
  const f = .021 * u + .0023 * v + .7 * Math.sin(v * .008) + s.phase;
  const g = v * .038 + t * 5.2 + 1.5 * Math.cos(4 * t + s.phase);
  const bunch = Math.exp(-(((v - 1050) / 260) ** 2));
  const wave = (s.folds ? 2.1 : 1) * (9 * Math.sin(f) + bunch * 8.5 * Math.sin(g));
  const x = Math.sign(t) * (390 * (a - .136 * a**4 * approach) * fullness * s.drape
    + 310 * sleeve) + 4 * Math.sin(g * .4) * approach;
  const z = (106 + 43 * chest + 17 * waist) * (1 - a ** 2.7) - 66 * sleeve + wave;
  const y = 110 + (v - 110) * film.bodyY + 22 * (1 - a*a) * approach
    + wave * .43 + 53 * sleeve + 8 * Math.sin(6 * t + s.phase) * bunch;
  const angle = s.yaw + .034 * Math.sin(v * .004 + s.phase);
  const depth = z * Math.cos(angle) - x * film.bodyX * Math.sin(angle);
  const perspective = s.distance / (s.distance - depth);
  const px = x * film.bodyX * Math.cos(angle) + z * Math.sin(angle) + s.lean * (y - 700);
  return { x: s.origin + px * perspective * s.scale, y: (700 + (y - 700) * perspective - s.top) * s.scale,
    z: depth, u, v, diffuse: 0, specular: 0 };
}

function mesh(s: Scene, film: Film) {
  const points = Array.from({ length: rows * columns }, (_, i) =>
    surface(s, film, (i % columns) * step, Math.floor(i / columns) * step));
  const ly = -.39, lx = s.light, lz = Math.sqrt(1 - lx*lx - ly*ly);
  const half = Math.sqrt(2 + 2 * lz);
  for (let i = 0; i < points.length; i++) {
    const p = points[i]!;
    const l = i % columns ? points[i-1]! : p;
    const r = i % columns === columns-1 ? p : points[i+1]!;
    const t = points[i-columns] ?? p, b = points[i+columns] ?? p;
    const ux = r.x-l.x, uy = r.y-l.y, uz = (r.z-l.z)*s.scale;
    const vx = b.x-t.x, vy = b.y-t.y, vz = (b.z-t.z)*s.scale;
    const nx = uy*vz-uz*vy, ny = uz*vx-ux*vz, nz = ux*vy-uy*vx;
    const len = Math.hypot(nx, ny, nz);
    const dot = (nx*lx + ny*ly + nz*lz) / len;
    p.diffuse = .57 + .44 * Math.max(0, dot) - .055 * (p.v/1550);
    p.specular = 11 * Math.max(0, (dot + nz/len) / half) ** 22;
  }
  return points;
}

type Triangle = [Vertex, Vertex, Vertex];

export function dress(s: Scene, film: Film, background: Raster) {
  const vertices = mesh(s, film);
  const { width, height } = background;
  const data = background.data.slice();
  const depth = new Float32Array(width * height).fill(-Infinity);
  // Keep a geometric index so truth queries can intersect the same triangles
  // at subpixel locations even when the camera samples only a tiny thumbnail.
  const stride = Math.ceil(width / 32);
  const bins: Triangle[][] = Array.from({ length: stride * Math.ceil(height / 32) }, () => []);
  function triangle(a: Vertex, b: Vertex, c: Vertex) {
    const dx = b.x-a.x, dy = b.y-a.y, ex = c.x-a.x, ey = c.y-a.y;
    const det = dx*ey - dy*ex;
    if (Math.abs(det) < 1e-8) return;
    const x0 = Math.max(0, Math.floor(Math.min(a.x,b.x,c.x)));
    const x1 = Math.min(width-1, Math.floor(Math.max(a.x,b.x,c.x)));
    const y0 = Math.max(0, Math.floor(Math.min(a.y,b.y,c.y)));
    const y1 = Math.min(height-1, Math.floor(Math.max(a.y,b.y,c.y)));
    const tri: Triangle = [a,b,c];
    for (let j = y0 >> 5; j <= (y1 >> 5); j++) {
      for (let i = x0 >> 5; i <= (x1 >> 5); i++) bins[j*stride+i]!.push(tri);
    }
    for (let j = y0; j <= y1; j++) {
      const y = (j+.5) / s.scale + s.top;
      for (let i = x0; i <= x1; i++) {
        const q = ((i+.5-a.x)*ey - (j+.5-a.y)*ex)/det;
        const r = ((j+.5-a.y)*dx - (i+.5-a.x)*dy)/det;
        if (q < 0 || r < 0 || q+r > 1) continue;
        const w = 1-q-r;
        const z = w*a.z + q*b.z + r*c.z, k = j * width + i;
        if (depth[k]! >= z) continue;
        const v = w*a.v + q*b.v + r*c.v;
        if (v >= film.hem) continue;
        const u = w*a.u + q*b.u + r*c.u;
        const color = film.texture[Math.floor(v)*CANVAS.width + Math.floor(u)]!;
        if ((color >>> 24) < 128) continue;
        const x = (i+.5-s.origin) / s.scale;
        if (covered(s,x,y)) continue;
        depth[k] = z;
        let light = w*a.diffuse + q*b.diffuse + r*c.diffuse;
        if (s.hard && x*s.side + .57*y - z*.35 > 416) light *= .65;
        if (s.strap && y > 119 && Math.abs(x - strapX(s,y) + s.light * 48) < 49) light *= .63;
        if (v < 245 && Math.abs(u - 650) < 140) light *= .88 + .12 * clamp((v - 170)/75, 0, 1);
        if (film.hem - v < 8) light *= .87;
        const sheen = w*a.specular + q*b.specular + r*c.specular;
        const bounce = 1 + 7 * Math.abs((u-650)/390) + 4 * v/1450;
        const gain = light * s.exposure;
        data[4*k] = (color & 255) * gain * s.tint[0] + sheen + bounce;
        data[4*k+1] = ((color >> 8) & 255) * gain + sheen + bounce * .68;
        data[4*k+2] = ((color >> 16) & 255) * gain * s.tint[2] + sheen + bounce * .85;
      }
    }
  }
  for (let j = 0; j < rows-1; j++) for (let i = 0; i < columns-1; i++) {
    const k = j*columns+i;
    const a = vertices[k]!, b = vertices[k+1]!, c = vertices[k+columns]!, d = vertices[k+columns+1]!;
    triangle(a,b,c);
    triangle(d,c,b);
  }

  function project({ x: u, y: v }: Point): Point | null {
    const k = Math.floor(v/step)*columns + Math.floor(u/step);
    const du = (u%step)/step, dv = (v%step)/step;
    const lower = du + dv > 1;
    const a = vertices[lower ? k+columns+1 : k]!, b = vertices[k+1]!, c = vertices[k+columns]!;
    const q = lower ? 1-dv : du, r = lower ? 1-du : dv, w = 1-q-r;
    const x = a.x*w + b.x*q + c.x*r, y = a.y*w + b.y*q + c.y*r;
    const z = a.z*w + b.z*q + c.z*r;
    if (x < 0 || y < 0 || x >= width || y >= height || covered(s, (x-s.origin)/s.scale, y/s.scale + s.top)) return null;
    for (const [p, m, n] of bins[(y >> 5)*stride + (x >> 5)]!) {
      const dx = m.x-p.x, dy = m.y-p.y, ex = n.x-p.x, ey = n.y-p.y;
      const det = dx*ey - dy*ex;
      const l = ((x-p.x)*ey - (y-p.y)*ex)/det;
      const t = ((y-p.y)*dx - (x-p.x)*dy)/det;
      if (l < 0 || t < 0 || l+t > 1) continue;
      if (p.v*(1-l-t)+m.v*l+n.v*t >= film.hem) continue;
      if (p.z*(1-l-t)+m.z*l+n.z*t > z + .001) return null;
    }
    return { x: x * Math.round(s.height*.78)/width, y: y * s.height/height };
  }
  return { image: { width, height, data }, project };
}
