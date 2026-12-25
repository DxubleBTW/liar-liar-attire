import { Group, Vector3 } from "three";
import { arrive, clamp, go, mix, spring, sway } from "../lib/ease";
import { DEEP, FIB, PAPER, Roll, stand, Trace, WRONG, type Make } from "../world/act";
import { Shirt } from "../world/cloth";
import { card, lens, note, photo, pin, ribbon, Ring, swatch } from "../world/kit";
import { blend, blocks, check, ferns, forget, INK, moon, stripeAt, STRIPES, striped, test, type Look } from "../world/looks";
import { Hanger } from "../world/props";
import { Room, WALL } from "../world/studio";
import { as, Word } from "../world/words";
import { BODIES, ROW, SIZE } from "./s4";

type P = [number, number];
const curve = (a: P, b: P, c: P, d: P, n: number) => Array.from({ length: n + 1 }, (_, i): P => { const t = i / n, u = 1 - t, f = (k: 0 | 1) => u ** 3 * a[k] + 3 * u * u * t * b[k] + 3 * u * t * t * c[k] + t ** 3 * d[k]; return [f(0), f(1)]; });
/** Half of the outline of the cut: neck, shoulder, sleeve, side and hem. */
const HALF: P[] = [...curve([0, 9.4], [5.4, 9.4], [9.1, 5.8], [9.2, 0.4], 7), [15.8, 2.6], ...curve([22.4, 4.9], [27, 6.7], [33, 11.9], [38.4, 16.6], 5), ...curve([29.1, 29.6], [27.8, 27.8], [26.6, 25], [26.7, 23], 3), [27, 36], [27.1, 50], ...curve([27.2, 64], [18, 65.2], [8, 65.4], [0, 65.4], 4)];
/** Around the whole shirt, from the neck and back to it. */
const EDGE: [number, number][] = [...HALF, ...HALF.slice(0, -1).reverse().map(([x, y]) => [-x, y] as P)];
const loss = (k: number, last = ""): Look => ({ key: `loss-${k.toFixed(4)}${last}`, base: INK.cloth, band: INK.navy, draw(c) { c.fillStyle = INK.navy; for (let i = 0; i < 10; i++) c.fillRect(-41, mix(stripeAt(i, 11), stripeAt(i, 10), k) - STRIPES.thick / 2, 82, STRIPES.thick); if (last) { c.fillStyle = last; c.fillRect(-41, stripeAt(10, 11) - STRIPES.thick / 2, 82, STRIPES.thick); } } });

/** The same people in real clothes, held against the photo of the shop. */
export const s5: Make = (s, T) => {
  const room = new Room(PAPER[5], s.env), p = T.part(5), add = room.scene, full = test("full");
  const wares = [moon(), blocks, check(), ferns(), striped()], crew = ROW.map((_, i) => { const g = new Group(), t = new Shirt(full); t.pose(BODIES[i]!); g.add(t); add.add(g); return { g, t }; });
  const title = new Word(as("head", DEEP, { align: "center" }), "Real products"), none = new Word(as("title", DEEP, { line: 0.94 }), "No\nnumbers");
  const real = T.at(5, "real products"), normal = T.at(5, "A normal"), compares = T.at(5, "compares"), own = T.at(5, "own photo"), mine = T.at(5, "In my real"), gray = T.at(5, "a gray"), came = T.at(5, "came back"), navy = T.at(5, "navy"), that = T.at(5, "that striped"), lose = T.at(5, "lose a");
  // The photo of the shop, and where the spots of that shirt are on it.
  const wide = 54, k0 = wide / 74.77, flat = new Shirt(check()); flat.pose("hang"); const pic = card(photo(s, check(), "hang", "#e9eefc"), wide, wide * 1.205), inPic = (x: number, y: number, z = 2) => { const v = flat.spot(x, y); return new Vector3(v.x * k0, (v.y + 31.5) * k0, z); };
  const cap = new Word(as("label", DEEP, { align: "center" }), "Shop photo"), cap2 = new Word(as("label", DEEP, { align: "center" }), "AI try-on");
  const names = ["Length", "Outline", "Color", "Print"], when = ["length", "outline", "color", "print"].map((w) => T.at(5, w)), rows = names.map((w) => ({ w: new Word(as("text", DEEP), w), m: pin("ok", 3.6) }));
  const tapes = [0, 1].map(() => new Trace(4, "#2242d6", 0.5)), edges = [0, 1].map(() => new Trace(EDGE.length, "#2242d6", 0.42)), chips = [0, 1].map(() => swatch(["#eef3ea", "#93c4a8", "#1f8a58"], 8.4)), glasses = [0, 1].map(() => lens(check(), 9, 3, 30, 1.7));
  // My own test: the neckband and the stripe.
  const shop = new Group(), tee = new Shirt(striped()), hanger = new Hanger(s.env); shop.add(tee, hanger); const made = new Group(), ai = new Shirt(loss(0)); ai.pose("worn-a"); made.add(ai);
  const strip = ribbon(ai, stripeAt(10, 11), STRIPES.thick, FIB), r1 = new Ring(1, "#2242d6", 0.055), r2 = new Ring(1, FIB, 0.055); made.add(strip);
  const label = note(48, 15, [{ text: "My real test with Clothsy", size: 34 }, { text: "Dec 24, 2026. Shown in 3D", size: 26, weight: 500, color: "#4a5488" }]);
  const w1 = new Word(as("text", DEEP), "In the shop"), w2 = new Word(as("text", DEEP, { align: "right" }), "AI try-on"), n1 = new Word(as("score", DEEP), "11"), n2 = new Word(as("score", WRONG, { align: "right" }), "11"), roll = new Roll(PAPER[6]);
  add.add(title, none, pic, cap, cap2, ...rows.flatMap((r) => [r.w, r.m]), ...tapes, ...edges, ...chips, ...glasses, shop, made, r1, r2, label, w1, w2, n1, n2, roll);
  const v = new Vector3(), q = new Vector3(), home = strip.userData.home as Vector3; let was = "";
  return { room, update(t) {
    // Five people change from the test shirt into products.
    const pick = go(t, normal - 0.15, 0.95), gone = go(t, mine - 0.5, 0.6);
    none.show(t, T.at(5, "no numbers") - 0.1, compares - 0.35, 150, 470, 0.5); title.show(t, real - 0.15, normal - 0.2, 960, 210);
    crew.forEach(({ g, t: c }, i) => {
      const far = Math.abs(i - 2), rise = 1100 * (1 - arrive(t, p.start - 0.24 + far * 0.05, 0.75)), out = go(t, normal - 0.25 + far * 0.04, 0.6);
      if (i === 2) { g.visible = gone < 1; stand(g, mix(960, 1490, pick) + gone * 1100, mix(330, 190, pick) + rise, pick * 2); g.scale.setScalar(mix(SIZE, 1.02, pick)); g.rotation.y = sway(t, normal + 0.4, 0.09, 0.6, 1.2) - gone * 0.8; }
      else { g.visible = out < 1; stand(g, ROW[i]! + Math.sign(i - 2) * out * 1200, 330 + rise); g.scale.setScalar(SIZE); g.rotation.y = Math.sign(i - 2) * out * 0.9; }
      c.wear(full, wares[i]!, go(t, real - 0.35 + i * 0.13, 0.6), "down", 0.03); g.updateMatrixWorld();
    });
    const a = arrive(t, compares - 0.2, 0.9); pic.visible = a > 0 && gone < 1; stand(pic, mix(-500, 430, a) - gone * 1100, 500, 1); pic.rotation.z = (1 - a) * -0.25 - 0.012; pic.updateMatrixWorld();
    cap.show(t, own - 0.1, mine - 0.4, 430, 920); cap2.show(t, own - 0.1, mine - 0.4, 1490, 920);
    const w3 = crew[2]!, onTee = (x: number, y: number, up = 1.2) => { w3.t.spot(x, y, v, q); return v.clone().addScaledVector(q, up).applyMatrix4(w3.g.matrixWorld); }, onPic = (x: number, y: number) => inPic(x, y).applyMatrix4(pic.matrixWorld);
    rows.forEach(({ w, m }, i) => { const f = when[i]! - 0.12; w.show(t, f, mine - 0.45, 876, 366 + i * 124, 0.45); const b = spring(t, f + 0.32, 2.2, 0.45) * (1 - go(t, mine - 0.5, 0.3)); m.visible = b > 0.01; stand(m, 812, 341 + i * 124, WALL + 1); m.scale.setScalar(Math.max(0.001, b * 1.1)); });
    // Length, outline, color, print: each one is shown on both.
    [onPic, onTee].forEach((on, j) => {
      const L = go(t, when[0]! - 0.2, 0.5), l0 = go(t, when[1]! - 0.2, 0.3), x = j ? 34 : 31, top = on(9.2, 0.8), low = on(24, 64.4), mid = on(0, 30), px = mid.x + (j ? 33 * 1.02 : x * k0);
      const A = new Vector3(px, top.y, 6), B = new Vector3(px, low.y, 6), h = 2.2; if (L > 0 && l0 < 1) tapes[j]!.draw([new Vector3(px - h, A.y, 6), A, B, new Vector3(px - h, B.y, 6)], L, l0); else tapes[j]!.visible = false;
      const e = go(t, when[1]! - 0.15, 0.62), e0 = go(t, when[2]! - 0.12, 0.4); if (e > 0 && e0 < 1) edges[j]!.draw(EDGE.map(([ex, ey]) => (j ? onTee(ex, ey, 0.4) : onPic(ex, ey))), e, e0); else edges[j]!.visible = false;
      for (const [o, f, to] of [[chips[j]!, when[2]!, when[3]! - 0.1], [glasses[j]!, when[3]!, mine - 0.5]] as const) { const b = spring(t, f - 0.05, 2, 0.5) * (1 - go(t, to, 0.22)); o.visible = b > 0.01; o.position.copy(on(0, 29)).z += 7; o.scale.setScalar(Math.max(0.001, b * (j ? 1.02 : 0.86))); }
    });
    // Close to both necks, then back to see all stripes.
    const i1 = arrive(t, mine - 0.25, 0.95), i2 = arrive(t, came - 0.2, 0.75), back = go(t, that - 0.25, 1);
    shop.visible = i1 > 0; const step = go(t, came - 0.35, 0.8); stand(shop, mix(mix(-700, 900, i1), 520, step), 330, 0); shop.scale.setScalar(1.36); shop.rotation.y = sway(t, mine + 0.3, 0.09, 0.55, 0.9); made.visible = i2 > 0; stand(made, mix(2900, 1400, i2), 330, 0); made.scale.setScalar(1.36); made.rotation.y = -(1 - i2) * 1.2 + sway(t, came + 0.4, 0.07, 0.6, 1.2);
    shop.updateMatrixWorld(); made.updateMatrixWorld();
    for (const [r, o, at, c] of [[r1, shop, gray + 0.15, tee], [r2, made, navy - 0.1, ai]] as const) { c.spot(0, 4.6, v).applyMatrix4(o.matrixWorld); r.pop(t, at, v, 6, that - 0.1); r.scale.x *= 15.5; r.scale.y *= 13; r.scale.z *= 10; r.position.y += 4.6; }
    const l = arrive(t, mine + 0.35, 0.7); label.visible = l > 0; stand(label, mix(1420, 960, step), mix(-120, mix(118, 158, back), l), 8); label.rotation.z = 0.02 + sway(t, mine + 0.6, 0.06, 1, 2); label.scale.setScalar(1 + back * 0.3);
    w1.show(t, mine + 0.2, that - 0.2, 64, 118); w2.show(t, came, that - 0.2, 1856, 118);
    n1.show(t, that + 0.45, 1e9, -150, 330); const less = Math.round(t * 60) / 60 > lose + 0.32; n2.tint(less ? WRONG : DEEP).say(less ? "10" : "11").put(2070, 330, arrive(t, that + 0.45, 0.55), undefined, 1 + 0.18 * (spring(t, lose + 0.32, 2.2, 0.3) - go(t, lose + 0.32, 0.2)));
    // The last stripe falls off, and the other ten spread out.
    const spread = clamp(go(t, lose + 0.12, 0.6)), turn = go(t, that + 0.3, 0.5), still = t < lose, look = loss(spread, still ? blend(INK.navy, FIB, turn) : ""), key = (spread > 0 && spread < 1) || (turn > 0 && turn < 1) ? look.key : ""; if (key !== was) { if (was) forget(was); was = key; } ai.wear(look);
    const f = Math.max(0, t - lose); strip.visible = !still && f < 2; strip.position.copy(home); strip.position.y -= 58 * f * f; strip.position.z += 9 * Math.min(1, f * 3); strip.rotation.set(f * 0.9, 0, f * 0.55);
    room.cam = { x: 0, y: mix(0, -15, back), zoom: mix(1, 0.78, back), yaw: 0, pitch: 0 }; roll.fall(t - p.end);
  } };
};
