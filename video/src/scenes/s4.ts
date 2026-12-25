import { Group, Quaternion, Vector3, type Mesh } from "three";
import { arrive, clamp, go, mix, random, spring, sway } from "../lib/ease";
import { DEEP, FIB, Line, PAPER, Roll, stand, WRONG, type Make } from "../world/act";
import { Shirt } from "../world/cloth";
import { gap, pin, Ring } from "../world/kit";
import { CELL, forget, INK, paintSquare, PAINT, plain, square, test } from "../world/looks";
import { Hanger, Paper, sheet } from "../world/props";
import { Room } from "../world/studio";
import { as, Word } from "../world/words";

const Z = new Vector3(0, 0, 1);
/** One numbered square as a piece of its own. */
export function patch(i: number, color?: string): Mesh { const q = square(i), p = new Paper(160, 160).paint("x", (c) => { c.fillStyle = color ?? q.color; c.fillRect(0, 0, 160, 160); paintSquare(c, 80, 80, 160, color ?? q.color, q.n); }), m = sheet(CELL, CELL, 0.7, 0.16, p.t, color ?? q.color); return m; }
export const ROW = [216, 588, 960, 1332, 1704], BODIES = ["worn-c", "worn-a", "worn-b", "worn-e", "worn-d"] as const, SIZE = 0.55;

/** 28 squares that we know by heart, on every person. */
export const s4: Make = (s, T) => {
  const room = new Room(PAPER[4], s.env), p = T.part(4), add = room.scene, r = random(21);
  const white = plain("#fbfaf6"), full = test("full"), main = new Group(), shirt = new Shirt(white), hanger = new Hanger(s.env); shirt.pose("hang"); main.add(shirt, hanger);
  const fly = Array.from({ length: 28 }, (_, i) => { const m = patch(i); add.add(m); return { m, from: new Vector3(-130 + r() * 90, -70 + r() * 150, 30 + r() * 40), spin: (r() - 0.5) * 7, tip: (r() - 0.5) * 6 }; });
  const FIBS = [{ who: 1, i: 15 }, { who: 2, i: 9 }, { who: 3, i: 14 }], crew = ROW.map((_, k) => { const g = new Group(), t = new Shirt(plain("#dfe5f2")); t.pose(BODIES[k]!); g.add(t); add.add(g); const f = FIBS.find((q) => q.who === k), m = pin(f ? "look" : "ok", 6.6); add.add(m); return { g, t, look: f ? test(`no-${f.i}`, (i) => i !== f.i) : full, m }; });
  const loose = FIBS.map(({ who, i }) => { const m = patch(i); crew[who]!.g.add(m); return m; }), other = patch(9, PAINT.p), hole = gap(CELL * 1.02), ghost = gap(CELL * 1.02, "#8b94b8"); crew[2]!.g.add(other); crew[3]!.g.add(hole); crew[1]!.g.add(ghost);
  const rings = FIBS.map(() => { const q = new Ring(5.4, FIB, 0.45); add.add(q); return q; });
  const n = new Word(as("count", DEEP), "28"), u = new Word(as("head", DEEP), "numbered squares");
  const api = new Word(as("head", DEEP), "Clothsy API"), steps = ["Upload", "Create", "Poll", "Save"].map((w) => new Word(as("text", DEEP), w)), wait = new Word(as("label", DEEP), "15 to 26 seconds for each try-on in my test");
  const names = ["moved", "new color", "missing"].map((w) => new Word(as("label", WRONG, { align: "center" }), w));
  const grid = Array.from({ length: 11 }, () => new Line(DEEP, 0.13)), roll = new Roll(PAPER[5]); add.add(main, n, u, api, ...steps, wait, ...names, ...grid, roll);
  const twenty = T.at(4, "twenty eight"), belongs = T.at(4, "and we know"), puts = T.at(4, "Clothsy's"), it = T.at(4, "puts it"), photos = T.at(4, "photos"), says = [T.at(4, "moves"), T.at(4, "changes"), T.at(4, "missing")], iff = T.at(4, "If a square"), now = T.at(4, "Now we know"), that = T.at(4, "that person");
  const v = new Vector3(), w = new Vector3(), q0 = new Quaternion(), q1 = new Quaternion(), land = (i: number) => twenty - 0.25 + i * 0.066;
  let was = 0;
  return { room, update(t) {
    const off = iff - 0.75, k = arrive(t, p.start - 0.2, 0.9), small = go(t, puts - 0.35, 0.8);
    const lift = go(t, off, 0.7); stand(main, mix(mix(960, 1330, go(t, twenty - 0.75, 0.8)), 190, small), mix(mix(-1000, 190, k), 96, small) - lift * 520); main.scale.setScalar(mix(1.13, 0.36, small)); main.rotation.set(0, sway(t, p.start + 0.2, 0.16, 0.55, 0.9), sway(t, p.start + 0.2, 0.03, 0.7, 1));
    const down = clamp(Math.floor((t - land(0) - 0.05) / 0.066) + 1, 0, 28); if (down !== was) { if (was > 0 && was < 28) forget(`test-first-${was}`); was = down; } shirt.wear(down === 28 ? full : down ? test(`first-${down}`, (i) => i < down) : white); main.updateMatrixWorld();
    fly.forEach(({ m, from, spin, tip }, i) => {
      const a = land(i) - 0.55, f = go(t, a, 0.6); m.visible = f > 0 && i >= down; if (!m.visible) return; const c = square(i); shirt.spot(c.x, c.y, v, w); v.addScaledVector(w, 0.12).applyMatrix4(main.matrixWorld);
      q1.setFromUnitVectors(Z, w).premultiply(main.quaternion); q0.setFromAxisAngle(w.set(1, 0.4, 0.2).normalize(), tip * (1 - f)); q1.multiply(q0).multiply(q0.setFromAxisAngle(Z, spin * (1 - f)));
      m.position.lerpVectors(from, v, f); m.position.z += Math.sin(f * Math.PI) * 22; m.position.y += Math.sin(f * Math.PI) * 12; m.quaternion.copy(q1); m.scale.setScalar(1.13 * (1 + 0.5 * Math.sin(f * Math.PI)));
    });
    const c = clamp(Math.floor((Math.round(t * 60) / 60 - land(0)) / 0.066) + 1, 0, 28); n.say(String(Math.max(1, c))).put(150, 640, c ? arrive(t, land(0), 0.4) + go(t, puts - 0.3, 0.35) : 0); u.show(t, T.at(4, "numbered") - 0.15, puts - 0.35, 160, 780);
    // Lines through the rows and columns: every square has its place.
    grid.forEach((l, i) => {
      const row = i < 7, on = go(t, belongs + 0.1 + (row ? i * 0.07 : 0.35 + (i - 7) * 0.09), 0.5) * (1 - go(t, puts - 0.45, 0.25));
      if (row) { const y = square(i * 4).y; shirt.spot(-16.5, y, v); shirt.spot(16.5, y, w); v.x -= 4; w.x += 4; } else { const x = square(i - 7).x; shirt.spot(x, 10.6, v); shirt.spot(x, 58, w); v.y += 1; w.y -= 3; }
      v.z = w.z = 9; v.applyMatrix4(main.matrixWorld); w.applyMatrix4(main.matrixWorld); l.span(v, w, on);
    });
    api.show(t, puts, off, 330, 176); steps.forEach((x, i) => { const a = it - 0.1 + i * 0.52; x.show(t, puts + 0.2 + i * 0.06, off, 336 + [0, 278, 541, 720][i]!, 262); x.material.opacity = 0.3 + 0.7 * go(t, a, 0.25); }); wait.show(t, photos - 0.5, off, 336, 330);
    crew.forEach(({ g, t: tee, look, m }, i) => {
      const a = arrive(t, puts + 0.25 + i * 0.09, 0.8); g.visible = a > 0; stand(g, ROW[i]!, mix(1300, mix(470, 330, lift), a)); g.scale.setScalar(SIZE); g.rotation.y = (1 - a) * 1.2 + sway(t, puts + 0.9 + i * 0.09, 0.1, 0.6, 1.2);
      tee.wear(plain("#dfe5f2"), look, go(t, it + 0.15 + i * 0.36, 0.55), "down", 0.03);
      const b = spring(t, now + 0.55 + i * 0.1, 2, 0.45); m.visible = b > 0.01; stand(m, ROW[i]! + 104, 372, 14); m.scale.setScalar(Math.max(0.001, b * 0.72)); g.updateMatrixWorld();
    });
    // What can go wrong with a square.
    FIBS.forEach(({ who, i }, k3) => {
      const { t: tee, g } = crew[who]!, c = square(i), m = loose[k3]!, on = t > it + 0.15 + who * 0.36 + 0.36, f = go(t, says[k3]! - 0.12, 0.5); m.visible = on;
      const put = (o: { position: Vector3; quaternion: Quaternion }, dx: number, dy: number, lift = 0.1) => { tee.spot(c.x + dx, c.y + dy, v, w); o.position.copy(v).addScaledVector(w, lift); o.quaternion.setFromUnitVectors(Z, w); };
      put(m, k3 === 0 ? f * 6.4 : 0, k3 === 0 ? f * 2.2 : 0, 0.1 + Math.sin(f * Math.PI) * 5); if (k3 === 0) { m.rotateZ(-0.35 * f); ghost.visible = f > 0.3; put(ghost, 0, 0, 0.12); }
      if (k3 === 1) { put(other, 0, 0, 0.1 + Math.sin(f * Math.PI) * 5); m.rotateY(f * Math.PI); other.rotateY((f - 1) * Math.PI); m.visible = on && f < 0.5; other.visible = f >= 0.5; }
      if (k3 === 2) { m.scale.setScalar(Math.max(0.001, 1 - f)); m.rotateZ(f * 2); hole.visible = f > 0.5; put(hole, 0, 0, 0.12); }
      tee.spot(c.x + (k3 === 0 ? 3.2 : 0), c.y + (k3 === 0 ? 1.1 : 0), v).applyMatrix4(g.matrixWorld); rings[k3]!.pop(t, says[k3]! + 0.25, v, 2.4); rings[k3]!.scale.multiplyScalar(k3 === 0 ? 0.84 : 0.52);
      names[k3]!.show(t, says[k3]! - 0.05, now + 0.1, ROW[who]!, 806, 0.4);
    });
    const z = go(t, iff - 0.5, 1) - go(t, now - 0.15, 0.9), last = go(t, that - 1.1, 1.3);
    room.cam = { x: last * 0, y: mix(0, -3.6, z), zoom: mix(1, 1.5, z), yaw: 0, pitch: 0 }; void INK; roll.fall(t - p.end);
  } };
};
