import { CanvasTexture, Group, SRGBColorSpace } from "three";
import { staticFile } from "remotion";
import { arrive, clamp, go, mix, spring, sway } from "../lib/ease";
import { DEEP, PAPER, Roll, stand, type Make } from "../world/act";
import { Shirt } from "../world/cloth";
import { get } from "../lib/get";
import { onBeat } from "../lib/time";
import { page, photo, pin, table } from "../world/kit";
import { canvas, moon } from "../world/looks";
import { Carton, gloss, Hanger, Phone, sheet } from "../world/props";
import { Room, WALL } from "../world/studio";
import { as, Word } from "../world/words";
import { PATHS } from "../../cloth/scenes.mjs";
import { label } from "./s3";

const APP = { fps: 30, w: 1280, h: 735 };
/** Try it, the picture and the box, and the name. */
export const s9: Make = (s, T) => {
  const room = new Room(PAPER[9], s.env), p = T.part(9), add = room.scene;
  // One take of the real app, on a screen.
  const c = canvas(1920, 1102), film = new CanvasTexture(c), laptop = new Group(); film.colorSpace = SRGBColorSpace; film.anisotropy = 12; film.generateMipmaps = true;
  const lid = sheet(119, 70.4, 3.4, 1.6, null, "#1a2150"), glass = sheet(114, 65.45, 1.8, 0.06, film); glass.position.z = 1.62; glass.castShadow = false; const m = glass.material[0]!; m.emissive.set("#ffffff"); m.emissiveMap = film; m.emissiveIntensity = 0.42; m.color.set("#a9a9a9"); m.roughness = 0.55; lid.material[0] = gloss("#1a2150", s.env, 0.4) as never; laptop.add(lid, glass);
  let ready = "", count = 0; const pics = new Map<number, Promise<ImageBitmap>>();
  const shot = (n: number) => { let q = pics.get(n); if (!q) { q = get(staticFile(`app/${String(n).padStart(4, "0")}.jpg`)).then((r) => r.blob()).then((b) => createImageBitmap(b)); pics.set(n, q); if (pics.size > 12) pics.delete(pics.keys().next().value!); } return q; };
  const you = T.at(9, "You can"), account = T.at(9, "account"), key = T.at(9, "key"), pick1 = T.at(9, "Pick some clothes"), pick2 = T.at(9, "pick some people"), see = T.at(9, "see what"), shirt = T.at(9, "The shirt"), should = T.at(9, "should be"), inBox = T.at(9, "in the box"), end = onBeat(inBox + 0.95);
  const free = [["No account", account - 0.12], ["No key", key - 0.12]] as const, steps = [["Pick clothes", pick1], ["Pick people", pick2], ["See the fibs", see]] as const;
  const w1 = free.map(([w]) => new Word(as("head", DEEP), w)), try1 = new Word(as("title", DEEP, { line: 0.94 }), "Try it"), w2 = steps.map(([w]) => new Word(as("text", DEEP), w)), ticks = steps.map(() => pin("ok", 3)), tag = new Word(as("label", DEEP, { align: "center" }), "Real app, screen recording. Waiting time sped up");
  // The picture and the box.
  const phone = new Phone(s.env, 34), carton = new Carton(61, 30, 37), box = new Group(), out = new Shirt(moon()), hanger = new Hanger(s.env), top = table("#ff9fae"), good = photo(s, moon(), "worn-b", "#e9eefc"), same = pin("ok", 9);
  carton.position.y = -78.5; box.add(carton, out, hanger); const roll = new Roll(PAPER[10]);
  add.add(laptop, try1, ...w1, ...w2, ...ticks, tag, phone, box, top, same, roll);
  // The end.
  const last = new Room(PAPER[10], s.env), name = label(), line = new Word(as("text", "#ffffff", { align: "center" }), "Catch AI try-on fibs before your customers do"), site = new Word(as("text", "#c3d0ff", { align: "center" }), "liar-liar-attire.pages.dev"); last.scene.add(name, line, site); line.receiveShadow = site.receiveShadow = false;
  const act = { room, ready: async (t: number) => {
    if (t > shirt + 0.3) return; count ||= ((await get(staticFile("app/app.json")).then((r) => r.json())) as { count: number }).count;
    // The picture moves in on the verdicts while they are counted.
    const n = Math.round(clamp((t - p.start) * APP.fps, 0, count - 1)), z = go(t, p.start + 6.55, 0.8), key = `${n} ${z.toFixed(3)}`; if (key === ready) return;
    const b = await shot(n), w = mix(APP.w, 628, z); const g = c.getContext("2d")!; g.imageSmoothingQuality = "high"; g.drawImage(b, mix(0, 652, z), mix(0, 130, z), w, (w * APP.h) / APP.w, 0, 0, c.width, c.height); film.needsUpdate = true; ready = key;
  }, update(t: number) {
    act.room = t < end ? room : last;
    const a = arrive(t, p.start - 0.2, 0.9), away = go(t, shirt - 0.45, 0.65);
    laptop.visible = a > 0 && away < 1; stand(laptop, mix(2700, 1244, a) + away * 1700, 480, 5); laptop.rotation.set(0, (1 - a) * -0.9 - 0.05 + sway(t, p.start + 0.5, 0.05, 0.4, 0.8), 0);
    try1.show(t, you, pick1 - 0.25, 72, 330, 0.5); w1.forEach((w, i) => w.show(t, free[i]![1], pick1 - 0.25, 76, 470 + i * 112, 0.5)); w2.forEach((w, i) => { const f = steps[i]![1] - 0.12; w.show(t, f, shirt - 0.4, 156, 400 + i * 112, 0.45); const b = spring(t, f + 0.15, 2.1, 0.45) * (1 - go(t, shirt - 0.4, 0.3)); ticks[i]!.visible = b > 0.01; stand(ticks[i]!, 104, 379 + i * 112, WALL + 1); ticks[i]!.scale.setScalar(Math.max(0.001, b * 1.1)); });
    tag.show(t, p.start + 0.9, shirt - 0.45, 1244, 925);
    // What is in the picture is in the box.
    const k = arrive(t, shirt - 0.3, 0.9), b = arrive(t, shirt - 0.15, 0.9), rise = inBox - 1.05, file = Math.max(0, t - rise);
    phone.visible = k > 0; stand(phone, mix(-500, 560, k), 540, 4); phone.scale.setScalar(1); phone.rotation.set(0, (1 - k) * -0.8 + 0.08 + sway(t, shirt + 0.4, 0.05, 0.5, 0.8), 0); page(phone.paper, { shop: good, title: "Halfmoon Tee", done: true });
    top.visible = box.visible = b > 0; stand(box, 1330, 250); box.scale.setScalar(0.84); top.position.y = box.position.y - 78.5 * 0.84; for (const o of [box, top]) o.position.y -= (1 - b) * 70; carton.open(go(t, rise - 0.38, 0.5), go(t, rise - 0.13, 0.45)); out.visible = hanger.visible = t > rise - 0.38; hanger.cord.position.y = 109.6 + 130 * (1 - go(t, rise - 0.18, 0.4)); out.pose("rise", file); const [hx, hy, hz, r] = PATHS.rise(file); hanger.position.set(hx, hy, hz); hanger.rotation.z = r;
    const f = spring(t, inBox + 0.12, 2, 0.42); same.visible = f > 0.01; stand(same, 945, 420, 6); same.scale.setScalar(Math.max(0.001, f)); void should;
    room.cam = { x: 0, y: 0, zoom: 1, yaw: 0, pitch: 0.075 * go(t, shirt - 0.3, 0.9) }; roll.fall(t - end);
    const j = arrive(t, end - 0.22, 0.75); stand(name, 960, mix(1500, 400, j), 6); name.scale.setScalar(1.14); name.rotation.set((1 - j) * -0.8, 0, (1 - j) * 0.1 + sway(t, end + 0.4, 0.01, 0.6, 1.3)); name.set(go(t, end - 0.02, 0.7), go(t, end + 0.08, 1));
    line.show(t, end + 0.75, 1e9, 960, 770, 0.6); site.show(t, end + 1.05, 1e9, 960, 868, 0.6); last.cam = { x: 0, y: 0, zoom: 1 + 0.02 * go(t, end, 4), yaw: 0, pitch: 0 };
  } };
  return act;
};
