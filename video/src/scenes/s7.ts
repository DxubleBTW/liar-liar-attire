import { arrive, clamp, go, mix, spring } from "../lib/ease";
import { PAPER, Roll, stand, type Make } from "../world/act";
import { card, photo, pin } from "../world/kit";
import { blocks, check, ferns, moon, striped, type Look } from "../world/looks";
import { Room, WALL } from "../world/studio";
import { as, Word } from "../world/words";

const COLS = 10, BETTER = [12], WORSE = [4, 17, 25];
/** The same 30 pictures, checked again after an update. Four of them have a new answer. */
export const s7: Make = (s, T) => {
  const room = new Room(PAPER[7], s.env), p = T.part(7), add = room.scene, wares: Look[] = [striped(), moon(), check(), ferns(), blocks], worn = ["worn-a", "worn-b", "worn-c", "worn-d", "worn-e"] as const;
  const bad: Record<number, Look> = { 4: { ...blocks }, 17: moon(true), 25: striped(10) };
  const cards = Array.from({ length: 30 }, (_, i) => { const w = wares[i % 5]!, old = photo(s, i === 12 ? check(1.5) : w, worn[Math.floor(i / 5) % 5]!, "#e4ecff", 390, 470), now = i === 4 ? photo(s, { ...ferns(1) }, worn[0], "#e4ecff", 390, 470) : photo(s, bad[i] ?? w, worn[Math.floor(i / 5) % 5]!, "#e4ecff", 390, 470), c = card(old, 14.2, 17.1, 0.7), m = BETTER.includes(i) ? pin("ok", 3) : WORSE.includes(i) ? pin("look", 3) : undefined; if (m) { m.position.set(6.6, 8.2, 1); c.add(m); } add.add(c); return { c, m, old, now }; });
  const update = new Word(as("title", "#ffffff", { align: "center" }), "AI update"), w1 = new Word(as("head", "#ffffff"), "1 better"), w2 = new Word(as("head", "#ffffff"), "3 worse"), w3 = new Word(as("head", "#aebfff"), "26 the same"), small = new Word(as("label", "#cfdcff"), "Simulated update"), dot1 = pin("ok", 4.4), dot2 = pin("look", 4.4), roll = new Roll(PAPER[8]);
  add.add(update, w1, w2, w3, small, dot1, dot2, roll);
  const news = T.at(7, "update"), run = T.at(7, "run the"), lists = T.at(7, "It lists"), better = T.at(7, "better"), worse = T.at(7, "worse");
  return { room, update(t) {
    const up = go(t, lists - 0.35, 0.8), lift = go(t, run - 0.55, 0.7);
    update.show(t, news - 0.35, run - 0.45, 960, 178, 0.5); void lift;
    cards.forEach(({ c, m, old, now }, i) => {
      const col = i % COLS, row = Math.floor(i / COLS), k = arrive(t, p.start - 0.22 + (col + row * 1.5) * 0.026, 0.65), f = go(t, run - 0.1 + (col + row * 1.6) * 0.05, 0.55), a = f * Math.PI;
      const hit = BETTER.includes(i) ? better : WORSE.includes(i) ? worse : 0, pop = hit ? spring(t, hit - 0.12 + (WORSE.indexOf(i) > 0 ? WORSE.indexOf(i) * 0.07 : 0), 1.9, 0.45) : 0, dim = go(t, better - 0.3, 0.5);
      stand(c, 195 + col * 170, mix(1500, 385 + row * 208, k) + up * 40, pop * 9 + Math.sin(a) * 6); c.scale.setScalar(0.98 + pop * 0.2); c.rotation.y = a > Math.PI / 2 ? a - Math.PI : a; c.visible = k > 0;
      const face = c.face.material[0]!, map = a > Math.PI / 2 ? now : old; if (face.map !== map) { face.map = face.emissiveMap = map; face.needsUpdate = true; } const g = hit ? 1 : mix(1, 0.62, dim); face.color.setScalar(g); c.edge[0]!.color.setScalar(g); if (m) { m.visible = pop > 0.01; m.scale.setScalar(Math.max(0.001, pop)); }
    });
    const word = (w: Word, d: typeof dot1 | undefined, x: number, at: number) => { w.show(t, at, 1e9, x + (d ? 66 : 0), 210, 0.5); if (d) { const b = spring(t, at + 0.1, 2.1, 0.45); d.visible = b > 0.01; stand(d, x, 178, WALL + 1); d.scale.setScalar(Math.max(0.001, b * 1.1)); } };
    word(w1, dot1, 150, better - 0.15); word(w2, dot2, 690, worse - 0.15); word(w3, undefined, 1240, worse + 0.35); small.show(t, better, 1e9, 108, 108); void clamp;
    room.cam = { x: 0, y: 0, zoom: 1, yaw: 0, pitch: 0 }; roll.fall(t - p.end);
  } };
};
