import { Color, Vector3 } from "three";
import { arrive, clamp, go, mix, random } from "../lib/ease";
import { DEEP, PAPER, Roll, WRONG, type Make } from "../world/act";
import { buttons, place } from "../world/props";
import { at, Room, WALL } from "../world/studio";
import { as, Word } from "../world/words";

const X = new Vector3(1, 0, 0), WHITE = new Color("#fbfaf6"), BLUE = new Color("#2f55ee"), HOT = new Color("#ff5a3c"), GONE = new Color("#8f9cc4");
/** One sewing button for each hidden fib. */
export const s8: Make = (s, T) => {
  const room = new Room(PAPER[8], s.env), p = T.part(8), add = room.scene, r = random(77);
  const N = 198, B = 193, one = buttons(N, 2.15), two = buttons(B, 2.15); add.add(one, two);
  const ask = new Word(as("score", DEEP, { align: "center" }), "Does it work?"), n = new Word(as("number", DEEP), "198"), hid = new Word(as("text", DEEP), "hidden fibs"), sim = new Word(as("label", DEEP, { line: 1.2 }), "Simulated photos of clothes,\nmade by a second AI"), hard = new Word(as("head", DEEP, { line: 1 }), "Real photos\nmay be\nharder"), t5 = new Word(as("text", DEEP), "on the test shirt"), fa = new Word(as("label", DEEP), "4 false alarms in 40 honest photos");
  const c1 = new Word(as("text", DEEP), "caught"), c2 = new Word(as("head", WRONG), "10"), c3 = new Word(as("text", WRONG), "to a person");
  const t1 = new Word(as("number", DEEP), "167"), t2 = new Word(as("text", DEEP), "of 193 caught"), t3 = new Word(as("text", "#4a5686"), "18 missed"), t4 = new Word(as("text", WRONG), "8 to a person"), site = new Word(as("text", DEEP), "liar-liar-attire.pages.dev"), roll = new Roll(PAPER[9]);
  add.add(ask, n, hid, sim, c1, c2, c3, t1, t2, t3, t4, t5, fa, hard, site, roll);
  const fibs = T.at(8, "one hundred ninety"), simu = T.at(8, "simulated"), caught = T.at(8, "caught"), n188 = T.at(8, "one hundred eighty"), sent = T.at(8, "sent the"), person = T.at(8, "person"), harder = T.at(8, "Real pictures"), shirt = T.at(8, "the test shirt"), lead0 = shirt - 1.05, misses = T.at(8, "misses"), every = T.at(8, "Every number");
  const ten = new Set<number>(); while (ten.size < 10) ten.add(Math.floor(r() * N)); const tens = [...ten], miss = new Set<number>(); while (miss.size < 18) miss.add(Math.floor(r() * B)); const eight = new Set<number>(); while (eight.size < 8) { const q = Math.floor(r() * B); if (!miss.has(q)) eight.add(q); }
  const rnd = Array.from({ length: N }, () => [r(), r(), r(), r()] as const), v = new Vector3(), axis = new Vector3(), c = new Color();
  const spot = (i: number, cols: number, x0: number, y0: number, step: number) => at(x0 + (i % cols) * step, y0 + Math.floor(i / cols) * step, WALL + 1.2);
  return { room, update(t) {
    const now = Math.round(t * 60) / 60;
    ask.show(t, p.start - 0.12, fibs - 1.05, 960, 610, 0.55);
    // 198 buttons fly to their places.
    for (let i = 0; i < N; i++) {
      const [a, b, d, e] = rnd[i]!, q = spot(i, 18, 850, 190, 57), from = fibs - 0.95 + (i / N) * 1.65 + a * 0.12, k = arrive(t, from, 0.75), k2 = clamp(k), col = i % 18, row = Math.floor(i / 18);
      let x = mix(q.x + (b - 0.5) * 60, q.x, k2), y = mix(q.y + 90 + d * 50, q.y, k2), z = mix(60 + e * 50, WALL + 0.8, k2), turn = Math.PI / 2 + (1 - k2) * (6 + a * 6), size = k > 0 ? 1 : 0;
      const wave = n188 - 0.55 + (col + row * 0.6) * 0.045, w = go(t, wave, 0.4), hand = ten.has(i); c.copy(WHITE).lerp(hand ? WHITE : BLUE, w); if (!hand) { z += Math.sin(w * Math.PI) * 5; turn += w * Math.PI * 2; }
      if (hand) { const j = tens.indexOf(i), o = go(t, sent - 0.1 + j * 0.05, 0.85), to = at(352 + (j % 5) * 62, 812 + Math.floor(j / 5) * 60, WALL + 1.2); c.lerp(HOT, go(t, sent - 0.35, 0.35)); x = mix(x, to.x, o); y = mix(y, to.y, o); z += Math.sin(o * Math.PI) * 38; turn += o * Math.PI * 2; }
      const loose = go(t, harder, 0.5); turn += loose * 0.5 * Math.sin(t * (7 + a * 5) + b * 6); x += loose * 0.35 * Math.sin(t * (9 + d * 5) + e * 6); const f = go(t, lead0 - 0.4 + a * 0.3, 0.75); y -= f * f * 170; z += Math.sin(Math.min(1, f) * Math.PI) * 20; turn += f * 5 * (b - 0.3); if (f >= 1) size = 0;
      axis.set(1, (1 - k2) * (b - 0.5), 0).normalize(); place(one, i, v.set(x, y, z), k2 >= 1 ? X : axis, turn, size); one.setColorAt(i, c);
    }
    one.instanceMatrix.needsUpdate = true; one.instanceColor!.needsUpdate = true;
    const cnt = clamp(Math.floor((now - fibs + 0.68) / 1.65 * 198), 0, 198), back = go(now, n188 - 0.5, 0.9), said = t > n188 - 0.5 ? Math.max(1, Math.round(188 * back)) : Math.max(1, cnt), gone = harder - 0.35;
    n.say(String(said)).put(128, 420, (cnt > 0 ? arrive(t, fibs - 0.68, 0.4) : 0) + go(t, gone, 0.35)); hid.show(t, T.at(8, "fibs") - 0.2, n188 - 0.8, 142, 510); c1.show(t, n188 - 0.62, gone, 142, 510, 0.35); sim.show(t, simu - 0.1, gone, 142, 590);
    c2.show(t, sent + 0.3, gone, 136, 878); c3.show(t, person - 0.15, gone, 664, 866); fa.show(t, caught + 0.5, gone, 142, 706); hard.show(t, harder - 0.05, lead0 - 0.15, 136, 330, 0.5);
    // The test shirt has its own test, and it is not perfect.
    const lead = lead0;
    for (let i = 0; i < B; i++) {
      const [a, b, d, e] = rnd[i]!, q = spot(i, 18, 850, 190, 57), k = arrive(t, lead + (i / B) * 0.8 + a * 0.1, 0.7), hot = eight.has(i), lost = miss.has(i), l = go(t, misses - 0.2 + a * 0.25, 0.5);
      c.copy(WHITE).lerp(hot ? HOT : lost ? GONE : BLUE, go(t, lead + 0.7 + (i % 18) * 0.03, 0.4)); const drop = lost ? l : 0;
      place(two, i, v.set(mix(q.x + (b - 0.5) * 60, q.x, k), mix(q.y + 90 + d * 50, q.y, k), mix(60 + e * 50, WALL + 0.8, k) + drop * 3), X, Math.PI / 2 + (1 - k) * (6 + a * 6) + drop * 0.5, k > 0 ? 1 - drop * 0.25 : 0); two.setColorAt(i, c);
    }
    two.instanceMatrix.needsUpdate = true; two.instanceColor!.needsUpdate = true;
    t1.show(t, lead + 0.3, 1e9, 128, 420); t2.show(t, lead + 0.55, 1e9, 142, 510); t5.show(t, lead + 0.62, 1e9, 142, 584); t3.show(t, misses - 0.2, 1e9, 142, 684); t4.show(t, misses + 0.1, 1e9, 142, 758); site.show(t, every + 0.1, 1e9, 142, 912, 0.5);
    room.cam = { x: 0, y: 0, zoom: 1, yaw: 0, pitch: 0 }; roll.fall(t - p.end);
  } };
};
