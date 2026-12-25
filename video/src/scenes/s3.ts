import { Group, InstancedMesh, CapsuleGeometry, Matrix4, Quaternion, Vector2, Vector3 } from "three";
import { arrive, clamp, go, leave, mix, spring, sway } from "../lib/ease";
import { PAPER, Roll, stand, type Make } from "../world/act";
import { card, photo, pin } from "../world/kit";
import { blocks, check, ferns, INK, moon, striped, weave } from "../world/looks";
import { matte, Paper, sheet } from "../world/props";
import { Room } from "../world/studio";
import { as, Word } from "../world/words";

/** The name, sewn on like the label in a shirt. Pictures pass below it and get checked. */
export function label(w = 122, h = 38) {
  const g = new Group(), paper = new Paper(w * 20, h * 20), body = sheet(w, h, 0.8, 0.9, paper.t, "#fbf8f1"), m = body.material[0]!;
  m.normalMap = weave("canvas"); m.normalMap.repeat.set(w / 8, h / 8); m.normalScale = new Vector2(0.4, 0.4);
  const spots: [number, number, number][] = [], ix = w / 2 - 1.9, iy = h / 2 - 1.9, step = 2.35;
  for (let x = -ix; x < ix; x += step) spots.push([x + step / 2, iy, 0]); for (let y = iy; y > -iy; y -= step) spots.push([ix, y - step / 2, Math.PI / 2]);
  for (let x = ix; x > -ix; x -= step) spots.push([x - step / 2, -iy, 0]); for (let y = -iy; y < iy; y += step) spots.push([-ix, y + step / 2, Math.PI / 2]);
  const thread = new InstancedMesh(new CapsuleGeometry(0.26, 1.15, 4, 8), matte("#2f55ee", 0.7), spots.length); thread.castShadow = thread.receiveShadow = true; thread.frustumCulled = false;
  g.add(body, thread);
  const M = new Matrix4(), Q = new Quaternion(), P = new Vector3(), S = new Vector3(), Z = new Vector3(0, 0, 1);
  /** `write` shows the name from left to right, `sew` runs the thread around. */
  const set = (write: number, sew: number) => {
    paper.paint(write.toFixed(3), (c) => {
      c.fillStyle = "#fbf8f1"; c.fillRect(0, 0, paper.w, paper.h); c.beginPath(); c.rect(0, 0, paper.w * write, paper.h); c.clip();
      c.fillStyle = "#1f3fd0"; c.textAlign = "center"; let size = 330; do { size -= 4; c.font = `400 ${size}px Limelight`; } while (c.measureText("Liar Liar Attire").width > paper.w * 0.86); c.fillText("Liar Liar Attire", paper.w / 2, paper.h / 2 + size * 0.34);
    });
    spots.forEach(([x, y, a], i) => { const k = clamp(sew * (spots.length + 6) - i, 0, 6) / 6; thread.setMatrixAt(i, M.compose(P.set(x, y, 0.95 + (1 - k) * 2), Q.setFromAxisAngle(Z, a + Math.PI / 2), S.setScalar(Math.max(0.001, k)))); }); thread.instanceMatrix.needsUpdate = true;
  };
  return Object.assign(g, { set });
}
export const s3: Make = (s, T) => {
  const room = new Room(PAPER[3], s.env), p = T.part(3), add = room.scene, name = label(), roll = new Roll(PAPER[4]);
  const looks = [striped(), blocks, moon(true), check(), ferns(1), striped(), check(), blocks], worn = ["worn-a", "worn-c", "worn-b", "worn-d", "worn-e", "worn-c", "worn-a", "worn-b"] as const;
  const cards = looks.map((l, i) => { const bad = i === 2 || i === 4, c = card(photo(s, l, worn[i]!, "#dfe8ff"), 25, 30.1), m = pin(bad ? "look" : "ok", 4.2); m.position.set(12, 15, 1.2); c.add(m); add.add(c); return { c, m, bad }; });
  const a = new Word(as("label", "#cfdcff", { align: "center" }), "AI pictures"), b = new Word(as("label", "#cfdcff", { align: "center" }), "Your customers"); add.add(name, a, b, roll);
  const checks = T.at(3, "checks"), before = T.at(3, "before"), first = checks + 0.45, step = 0.56; void INK;
  return { room, update(t) {
    const k = arrive(t, p.start - 0.24, 0.8), up = go(t, checks - 0.35, 0.75);
    stand(name, 960, mix(mix(1500, 500, k), 262, up), 6); name.scale.setScalar(mix(1.28, 0.86, up)); name.rotation.set((1 - k) * -0.8, 0, (1 - k) * 0.12 + sway(t, p.start + 0.5, 0.012, 0.6, 1.3));
    name.set(go(t, p.start + 0.02, 1), go(t, p.start + 0.15, 1.35));
    cards.forEach(({ c, m, bad }, i) => {
      const at = first + i * step, x = 960 + (t - at) * 600, drop = bad ? leave(t, at + 0.3, 0.75) : 0, seen = spring(t, at, 2.2, 0.42);
      c.visible = x > -260 && x < 2200 && drop < 1; if (!c.visible) return;
      stand(c, bad ? Math.min(x, 960 + 180 + (x - 1140) * 0.4) : x, 700 + drop * 800, 2 + drop * 26); c.rotation.set(drop * -0.7, Math.sin((x - 960) * 0.0016) * 0.14, Math.sin(i * 2.4) * 0.035 + drop * 0.6 * (i % 4 ? 1 : -1)); m.visible = seen > 0.01; m.scale.setScalar(Math.max(0.001, seen));
    });
    a.show(t, checks + 0.1, 1e9, 230, 952); b.show(t, before + 0.4, 1e9, 1690, 952);
    room.cam = { x: 0, y: 0, zoom: 1, yaw: 0, pitch: 0 }; roll.fall(t - p.end);
  } };
};
