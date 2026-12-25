import { Group, Vector3 } from "three";
import { arrive, clamp, go, mix, sway } from "../lib/ease";
import { DEEP, PAPER, Roll, stand, type Make } from "../world/act";
import { Shirt } from "../world/cloth";
import { card, page, photo, Ring, table } from "../world/kit";
import { moon, plain } from "../world/looks";
import { Carton, Hanger, Phone } from "../world/props";
import { Room } from "../world/studio";
import { as, Word } from "../world/words";
import { PATHS } from "../../cloth/scenes.mjs";

/** The shop shows a tee, the AI paints another one, and the box holds the first. */
export const s2: Make = (s, T) => {
  const room = new Room(PAPER[2], s.env), p = T.part(2), add = room.scene;
  const inShop = photo(s, moon(), "hang", "#e9eefc"), onBody = photo(s, moon(), "worn-b", "#e9eefc"), wrong = photo(s, moon(true), "worn-b", "#e9eefc");
  const phone = new Phone(s.env, 34), tee = new Shirt(moon()), pic = card(inShop, 40, 48.2), ring = new Ring(11.5);
  tee.pose("worn-b");
  const blank = plain("#fffaf6", "#fffaf6");
  const box = new Group(), carton = new Carton(61, 30, 37), out = new Shirt(moon()), hanger = new Hanger(s.env), top = table("#ff9fae");
  carton.position.y = -78.5; box.add(carton, out, hanger);
  const w1 = new Word(as("text", DEEP, { align: "center" }), "Half moon"), w2 = new Word(as("text", DEEP, { align: "center" }), "Full moon");
  const roll = new Roll(PAPER[3]); add.add(phone, tee, pic, ring, top, box, w1, w2, roll);
  const person = T.at(2, "on a person"), but = T.at(2, "but the AI"), paints = T.at(2, "paints the"), again = T.at(2, "again"), other = T.at(2, "a different"), cust = T.at(2, "The customer"), orders = T.at(2, "orders"), some = T.at(2, "something"), v = new Vector3();
  return { room, update(t) {
    // The phone comes, leaves, and comes back with the wrong picture.
    const second = t > but + 0.9, i = second ? arrive(t, cust - 0.35, 0.9) : arrive(t, p.start - 0.2, 0.9) - go(t, but - 0.15, 0.6);
    phone.visible = i > 0.002; stand(phone, second ? 470 : mix(960, 520, go(t, person - 0.35, 0.8)), mix(1700, second ? 560 : 505, i), 4); phone.scale.setScalar(second ? 0.98 : 1.12); phone.rotation.set(0, (1 - i) * 0.9 + 0.1 + sway(t, p.start, 0.04, 0.25, 0.2), (1 - i) * 0.12);
    const press = clamp(1 - Math.abs(t - orders - 0.2) / 0.14);
    page(phone.paper, second ? { shop: wrong, title: "Halfmoon Tee", press, done: t > orders + 0.24 } : { shop: inShop, next: onBody, slide: go(t, person - 0.25, 0.5), title: "Halfmoon Tee" });
    // The tee steps out of the picture, loses its paint and is painted again.
    const k = arrive(t, person - 0.1, 0.9), mid = go(t, but - 0.1, 0.9), gone = go(t, cust - 0.45, 0.6); tee.visible = t > person - 0.1 && gone < 1;
    stand(tee, mix(mix(760, 1310, k), 1290, mid) + gone * 1300, mix(230, 205, mid), 2); tee.scale.setScalar(mix(0.35, 0.98, k) + mid * 0.1); tee.rotation.y = (1 - k) * -1.1 + sway(t, person + 0.3, 0.1, 0.6, 1.2) + gone * 0.9;
    const wipe = go(t, paints - 0.25, 0.75), brush = clamp((t - again + 0.1) / (other - again - 0.35));
    if (t < again - 0.1) tee.wear(moon(), blank, wipe, "noise", 0.12); else tee.wear(blank, moon(true), brush, "strokes", 0.03);
    const c = arrive(t, but + 0.1, 0.8), away = go(t, cust - 0.45, 0.5); pic.visible = c > 0 && away < 1; stand(pic, mix(-420, 480, c) - away * 1100, 470, 0); pic.rotation.z = 0.045 + (1 - c) * 0.3;
    w1.show(t, other - 0.1, cust - 0.5, 480, 148); w2.show(t, other + 0.12, cust - 0.5, 1290, 148);
    tee.spot(0, 26, v).multiplyScalar(tee.scale.x).add(tee.position); ring.pop(t, other + 0.1, v, 2, cust - 0.45);
    // The box.
    const b = arrive(t, cust - 0.1, 0.9); top.visible = box.visible = b > 0; const file = Math.max(0, t - some - 0.12);
    stand(box, 1330, 250); box.scale.setScalar(0.84); top.position.y = box.position.y - 78.5 * 0.84; for (const o of [box, top]) o.position.y -= (1 - b) * 70;
    carton.open(go(t, some - 0.5, 0.5), go(t, some - 0.25, 0.45)); out.visible = hanger.visible = t > some - 0.5; hanger.cord.position.y = 109.6 + 130 * (1 - go(t, some - 0.3, 0.4));
    out.pose("rise", file); const [hx, hy, hz, r] = PATHS.rise(file); hanger.position.set(hx, hy, hz); hanger.rotation.z = r;
    room.cam = { x: 0, y: 0, zoom: 1 + 0.02 * go(t, p.start, 5), yaw: 0, pitch: 0.075 * go(t, cust - 0.3, 0.9) };
    roll.fall(t - p.end);
  } };
};
