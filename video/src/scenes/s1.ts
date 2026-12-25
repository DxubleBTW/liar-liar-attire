import { Group, Mesh, TorusGeometry, Vector3 } from "three";
import { arrive, clamp, go, mix, spring, sway } from "../lib/ease";
import { DEEP, FIB, Line, PAPER, Roll, stand, WRONG, type Make } from "../world/act";
import { Shirt } from "../world/cloth";
import { forget, INK, stripeAt, striped } from "../world/looks";
import { Hanger, matte, solid } from "../world/props";
import { Room } from "../world/studio";
import { as, Word } from "../world/words";
import { PATHS } from "../../cloth/scenes.mjs";

/** One striped tee, counted twice. */
export const s1: Make = (s, T) => {
  const room = new Room(PAPER[1], s.env), p = T.part(1), add = room.scene;
  const shop = new Group(), shirt = new Shirt(striped()), hanger = new Hanger(s.env); shop.add(shirt, hanger);
  const other = new Group(), made = new Shirt(striped(10, INK.navy)); other.add(made); made.pose("worn-a");
  const eleven = T.at(1, "eleven"), here = T.at(1, "Here is"), ten = T.at(1, "Ten"), would = T.at(1, "Would you");
  const big = new Word(as("count", DEEP), "11"), unit = new Word(as("head", DEEP), "stripes");
  const hook = new Word(as("title", DEEP, { line: 0.92 }), "Spot\nthe fib");
  const n1 = new Word(as("score", DEEP), "11"), n2 = new Word(as("score", WRONG), "10");
  const l1 = new Word(as("label", DEEP, { align: "center" }), "In the shop"), l2 = new Word(as("label", DEEP, { align: "center" }), "After an AI try-on (3D copy)");
  const lines = Array.from({ length: 11 }, (_, i) => new Line(i === 10 ? FIB : DEEP, i === 10 ? 0.5 : 0.26)), ring = solid(new Mesh(new TorusGeometry(2.2, 0.5, 12, 40), matte(FIB)));
  const roll = new Roll(PAPER[2]);
  add.add(shop, other, hook, big, unit, n1, n2, l1, l2, ...lines, ring, roll);
  const a = new Vector3(), b = new Vector3(), counted = (t: number, from: number, step: number, n: number) => clamp(Math.floor((t - from) / step) + 1, 0, n);
  let lit = "";
  return { room, update(t) {
    const born = p.start - 0.27, file = Math.max(0, t - born), step = 0.105, from = eleven - 0.42;
    shirt.pose("drop", file);
    const [hx, hy, hz, r] = PATHS.drop(file); hanger.position.set(hx, hy, hz); hanger.rotation.z = r;
    const side = go(t, here - 0.25, 0.8), size = mix(1.08, 0.92, side);
    stand(shop, mix(600, 505, side), mix(205, 235, side)); shop.scale.setScalar(size);
    // Each stripe shines when it is counted.
    const shine = (i: number) => (t < from ? 0 : Math.exp(-Math.max(0, t - from - i * step) * 2.6) * (t >= from + i * step ? 1 : 0)), active = t > from && t < from + 11 * step + 1.6;
    const key = active ? t.toFixed(3) : "";
    if (key !== lit) { if (lit) forget(`striped-11-${INK.grey}-${lit}`); lit = key; }
    shirt.wear(active ? striped(11, INK.grey, shine, key) : striped());
    const n = counted(t, from, step, 11);
    hook.show(t, p.start - 1, from - 0.45, 1090, 500, 0.6);
    big.say(String(Math.max(1, n))).put(1130, 700, n > 0 ? arrive(t, from, 0.4) + go(t, here - 0.2, 0.35) : 0);
    unit.show(t, from + 0.25, here - 0.25, 1146, 838);
    // The same tee comes in on a person that is not drawn.
    const k = arrive(t, here + 0.35, 1.1); other.visible = t > here + 0.35;
    stand(other, mix(2500, 1275, k), 235); other.scale.setScalar(0.92); other.rotation.y = (1 - k) * -1.5 + sway(t, here + 0.8, 0.12, 0.7, 1.6);
    n1.show(t, here + 0.45, 1e9, 66, 400); l1.show(t, here + 0.45, 1e9, 505, 935); l2.show(t, T.at(1, "after an"), 1e9, 1275, 935);
    const m = counted(t, ten - 0.78, 0.085, 10); n2.say(String(Math.max(1, m))).put(1650, 400, m > 0 ? arrive(t, ten - 0.78, 0.3) : 0, undefined, 1 + 0.16 * (spring(t, ten, 2.2, 0.3) - go(t, ten, 0.2)));
    // A line for every stripe. The last one has nobody to go to.
    shop.updateMatrixWorld(); other.updateMatrixWorld();
    lines.forEach((l, i) => {
      shirt.spot(25, stripeAt(i, 11), a).applyMatrix4(shop.matrixWorld); a.z += 1.5;
      if (i < 10) { made.spot(-25, stripeAt(i, 10), b).applyMatrix4(other.matrixWorld); b.z += 0.5; } else b.set(a.x + 13, a.y - 1.5, a.z + 1);
      l.span(a, b, go(t, would - 0.15 + i * 0.045, 0.5));
      if (i === 10) { const g = spring(t, would + 0.75, 2, 0.4); ring.visible = g > 0.01; ring.position.copy(b).x += 2.2 * 1; ring.scale.setScalar(Math.max(0.001, g)); }
    });
    room.cam = { x: 0, y: 0, zoom: 1 + 0.025 * go(t, p.start, p.end - p.start), yaw: sway(t, p.start, 0.01), pitch: 0 };
    roll.fall(t - p.end);
  } };
};
