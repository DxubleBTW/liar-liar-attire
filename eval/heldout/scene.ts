import { clamp, createRaster, seededRandom } from "../../src/core/image/raster";
import { hexToRgb, type Rgb } from "../../src/core/image/color";

export function scene(seed: number, i: number) {
  const random = seededRandom(seed ^ Math.imul(0x9e3779b1, i + 1));
  const pick = <T>(items: T[]) => items[Math.floor(random() * items.length)]!;
  const crop = i % 11 === 4;
  const tucked = !crop && i % 9 === 5;
  const strap = i % 7 === 2;
  const hard = i % 6 === 3;
  const fog = i % 23 === 16;
  const folds = i % 4 === 1;
  const side = random() < .5 ? -1 : 1;
  const yaw = side * (i % 5 === 1 ? 20 : 16 * random());
  const drape = .91 + random() * .21;
  const lean = .15 * (random() - .5);
  const exposure = i % 8 === 7 ? .72 : i % 8 === 6 ? 1.15 : .96 + .08 * random();
  const temp = pick([-1, 0, 0, 1]);
  const tint: Rgb = [1 + .105 * temp, 1, 1 - .13 * temp];
  const height = pick([640, 768, 896, 1024, 1152, 1280]);
  const sensor = fog ? 56 : i % 6 === 5 ? 416 : Math.round(height * (1.04 + random() * .16));
  const top = i % 4 === 3 ? -110 : -475 - random() * 124;
  const bottom = crop ? 1020 + random() * 132 : 1580 + random() * 275;
  const scale = sensor / (bottom - top);
  const width = Math.round(.78 * sensor);
  const origin = width * (.43 + random() * .14);
  const phase = random() * Math.PI * 2;
  const light = (random() < .5 ? 1 : -1) * (.22 + random() * .54);
  const blur = fog || i % 6 === 5 || i % 10 === 8;
  const sharp = !blur && i % 3 === 0;
  const harmless = [
    `yaw ${yaw.toFixed(1)} deg`, drape > 1 ? "loose drape" : "tight drape",
    temp === 0 ? "neutral light" : temp > 0 ? "warm light" : "cool light",
    folds && "strong folds", hard && "hard window shadow", strap && "bag strap", crop && "waist crop",
    tucked && "tucked hem", exposure < .8 && "underexposed", exposure > 1.1 && "overexposed",
    fog && "unreadable thumbnail", sensor < 640 && "low resolution", blur && "defocus",
    sharp && "sharpening", "block compression",
  ].filter((s): s is string => !!s);
  const skin = hexToRgb(pick(["#9b6246", "#ca835d", "#f0b993", "#76402b", "#573427", "#de9f74"]));
  const jeans = hexToRgb(pick(["#18171c", "#34506a", "#526176", "#1e222a", "#8b7463"]));
  const wall = hexToRgb(pick(["#dfd6ca", "#a6b7b1", "#98a8bb", "#d2aa95", "#cfc5b7"]));
  const hair = hexToRgb(pick(["#3a2b23", "#27272a", "#583727", "#352320"]));
  const long = random() < .4;
  const distance = 3100 + random() * 2400;
  return { i, height, width, sensor, scale, origin, top, phase, drape, lean, yaw: yaw * Math.PI / 180,
    folds, light, tint, hard, strap, tucked, fog, sharp, blur, exposure, skin, jeans, wall, hair, long,
    harmless, distance, side };
}
export type Scene = ReturnType<typeof scene>;

export const strapX = (s: Scene, y: number) => s.side * (295 - .53 * (y - 100)) + s.lean * (y - 700);
export const beltY = (x: number) => 1168 + .00016 * x * x;
const beltWidth = (x: number, y: number) => 366 + 32 * clamp((y-1180)/215, 0, 1) - .00022 * x*x;
function bag(s: Scene, x: number, y: number) {
  const dx = x*s.side + 371;
  const dy = y - 1437 - .12*dx;
  return Math.max(Math.abs(dx)-93, 0)**2 + Math.max(Math.abs(dy)-118, 0)**2 < 35**2;
}

export function covered(s: Scene, x: number, y: number) {
  return (s.strap && ((y >= 124 && y < 1440 && Math.abs(x - strapX(s, y)) < 39) || bag(s,x,y))) ||
    (s.tucked && Math.abs(x) < beltWidth(x,y) && y > beltY(x));
}

// Screen-space mannequin, arms, denim and room. Coordinates are in camera-plane units.
export function portrait(s: Scene) {
  const image = createRaster(s.width, s.sensor);
  const { width, data } = image;
  const headX = -s.lean * 870;
  const backdrop = s.side * 525;
  for (let j = 0; j < s.sensor; j++) {
    const y = s.top + (j + .5) / s.scale;
    const hip = s.tucked ? 0 : s.lean * 480;
    const reach = clamp((y - 235)/370, 0, 1);
    const elbow = clamp((y-600)/280, 0, 1);
    const wrist = clamp((y-880)/495, 0, 1);
    const armX = (323 + 111 * reach + 32 * elbow - 40 * wrist) * Math.cos(s.yaw);
    for (let i = 0; i < width; i++) {
      const x = (i + .5 - s.origin) / s.scale;
      const k = 4 * (j * width + i);
      const a = Math.abs(x - hip);
      const dx = x - backdrop;
      let rgb = s.wall;
      let f = .99 + .00016 * x * s.side - .00009 * y;
      if (Math.abs(dx) < 147) {
        f *= Math.abs(dx) > 122 ? .57 : (y - s.side * dx + 350) % 385 < 18 ? .77 : 1.16;
      } else if (Math.abs(x + backdrop) < 243 && y > 545) {
        f *= (y - 545) % 307 < 32 ? .52 : .76;
        if (y > 850 && y < 1155 && Math.abs(x + backdrop) % 120 < 73) f *= .75;
      }
      const hx = x - headX;
      const h = hx / 170, v = (y + 184) / 227;
      const head = h*h + v*v;
      const hair = (hx/198)**2 + (Math.min(0,y+211)/237)**2 < 1;
      if (hair && y < (s.long ? 241 : -125 + hx*.2 + 16 * Math.cos(.032*hx))) {
        rgb = s.hair;
        f = .84 + .001 * hx;
      }
      if (Math.abs(hx) < 114 && y > -112 && y < 307) {
        rgb = s.skin;
        f = .74 + .0014 * y + hx * .0006;
      }
      if (y > 143 && y < 419 && Math.abs(x - s.lean * (y - 700)) < 164 + .64 * (y-143)) {
        rgb = s.skin;
        f = .88;
      }
      if (head < 1) {
        rgb = y < -296 + .003 * hx * hx + 16 * Math.sin(hx * .027) ? s.hair : s.skin;
        f = .65 + .37 * Math.sqrt(1 - head) + h * s.light * .25 - .075 * v;
      }
      const jeansWidth = s.tucked ? beltWidth(x,y) : 253 + 100 * clamp((y-1130)/280, 0, 1);
      if (s.tucked && y >= 941 && a < 277) {
        rgb = s.jeans;
        f = .64;
      }
      if (y >= (s.tucked ? beltY(x) : 972) && a < jeansWidth) {
        rgb = s.jeans;
        f = .99 - .0005 * a + .12 * Math.cos(a * .026 + y * .003);
        if (y < beltY(x) + 61 || a < 9 || Math.abs(a - 323 + .53 * (y - 1260)) < 6 && y < 1510) f *= .55;
        if (a < 51 && s.tucked && y < beltY(x) + 51) f *= 2;
      }
      const arm = Math.abs(x - s.lean * (Math.min(y, 900) - 700)) - armX;
      const radius = (91 - 42 * wrist + 9 * Math.sin(wrist*Math.PI))
        * Math.sqrt(Math.max(0, 1 - (Math.max(0,460-y)/211)**2));
      const palm = (arm/59)**2 + ((y-1443)/127)**2;
      const thumb = ((arm+46)/29)**2 + ((y-1438)/68)**2;
      if ((y < 1420 && Math.abs(arm) < radius) || palm < 1 || thumb < 1) {
        rgb = s.skin;
        f = .69 + .28 * Math.sqrt(Math.max(0, 1 - (arm/radius)**2)) + arm * .001 - .18 * clamp((558 - y)/100, 0, 1);
        if (y > 1490 && Math.abs((arm+120)%23 - 11) < 2) f *= .8;
      }
      if (s.strap && y >= 124 && y < 1440 && Math.abs(x - strapX(s,y)) < 39) {
        const dist = Math.abs(x - strapX(s,y));
        rgb = [53, 46, 43];
        f = dist > 34 ? .55 : dist > 31 ? 1.7 : y > 574 && y < 630 ? 2.25 : 1;
      }
      if (s.strap && bag(s,x,y)) {
        const front = y - .12 * (x*s.side + 371);
        rgb = [66, 53, 44];
        f = front < 1380 ? 1.2 : front < 1393 ? .55 : .93;
      }
      f *= s.exposure;
      data[k] = rgb[0] * f * s.tint[0];
      data[k+1] = rgb[1] * f * s.tint[1];
      data[k+2] = rgb[2] * f * s.tint[2];
      data[k+3] = 255;
    }
  }
  return image;
}
