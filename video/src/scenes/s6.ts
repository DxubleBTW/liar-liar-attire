import { Group } from "three";
import { arrive, clamp, go, mix, spring, sway } from "../lib/ease";
import { DEEP, FIB, PAPER, Roll, stand, WRONG, type Make } from "../world/act";
import { card, page, photo, Ring } from "../world/kit";
import { blocks, ferns, striped } from "../world/looks";
import { Phone, Tag, type Paper } from "../world/props";
import { Room } from "../world/studio";
import { as, Word } from "../world/words";

type Mark = "ok" | "note" | "hand";
/** What a tag says: its mark, its answer and how many pictures got it. Or, on its back, the reason. */
function print(p: Paper, kind: Mark, back = 0) {
  p.paint(`${kind}${back}`, (g) => {
    const W = p.w, color = { ok: "#0f8a5f", note: "#2f55ee", hand: FIB }[kind], words = { ok: ["Show it"], note: ["Show it", "with a note"], hand: ["Check it", "by hand"] }[kind], n = { ok: "19", note: "2", hand: "9" }[kind];
    g.fillStyle = "#fffdf8"; g.fillRect(0, 0, W, p.h); g.textAlign = "center"; g.lineCap = g.lineJoin = "round";
    const mark = (x: number, y: number, r: number) => { g.fillStyle = color; g.beginPath(); g.arc(x, y, r, 0, 7); g.fill(); g.strokeStyle = g.fillStyle = "#fff"; g.lineWidth = r * 0.22; g.beginPath(); if (kind === "ok") { g.moveTo(x - r * 0.42, y + r * 0.04); g.lineTo(x - r * 0.1, y + r * 0.36); g.lineTo(x + r * 0.46, y - r * 0.32); g.stroke(); } else if (kind === "note") { for (const [dy, l] of [[-0.3, 0.45], [0, 0.45], [0.3, 0.1]] as const) { g.moveTo(x - r * 0.45, y + r * dy); g.lineTo(x + r * l, y + r * dy); } g.stroke(); } else { g.moveTo(x, y - r * 0.5); g.lineTo(x, y + r * 0.12); g.stroke(); g.beginPath(); g.arc(x, y + r * 0.48, r * 0.13, 0, 7); g.fill(); } };
    if (back) { g.fillStyle = "#5a6494"; g.font = "650 64px Gabarito"; g.fillText("Reason", W / 2, 262); g.fillStyle = "#18225a"; g.font = "800 98px Gabarito"; ["The print", "was", "redrawn"].forEach((w, i) => g.fillText(w, W / 2, 400 + i * 104)); mark(W / 2, 780, 78); return; }
    mark(W / 2, 330, 128); g.fillStyle = "#18225a"; g.font = "800 100px Gabarito"; words.forEach((w, i) => g.fillText(w, W / 2, 600 + i * 104 - (words.length - 1) * 20)); g.font = "800 112px Gabarito"; const a = g.measureText(`${n} `).width, b = g.measureText("of 30").width; g.textAlign = "left"; g.fillStyle = color; g.fillText(n, (W - a - b) / 2, 892); g.fillStyle = "#5a6494"; g.fillText("of 30", (W - a - b) / 2 + a, 892);
  });
}
/** Three answers on three swing tags, then one reason, and what the customer gets to see. */
export const s6: Make = (s, T) => {
  const room = new Room(PAPER[6], s.env), p = T.part(6), add = room.scene;
  const kinds: Mark[] = ["ok", "note", "hand"], says = [T.at(6, "show it"), T.at(6, "show it", "start", 1), T.at(6, "check it")], tags = kinds.map((k) => { const t = new Tag(36, 51, "#fffdf8", 20, 120); print(t.paper, k); add.add(t); return t; });
  const every = T.at(6, "Every picture"), reason = T.at(6, "You also"), here = T.at(6, "Here"), redrawn = T.at(6, "redrawn"), so = T.at(6, "so the shop"), keeps = T.at(6, "keeps"), never = T.at(6, "never");
  const good = photo(s, ferns(), "hang", "#f3f7ff"), bad = photo(s, ferns(1), "worn-b", "#f3f7ff"), small = new Word(as("label", DEEP, { align: "center" }), "Sample check, simulated pictures"), three = new Word(as("title", DEEP, { align: "center" }), "Three answers");
  const a = card(good, 50, 60.25), b = card(bad, 50, 60.25), la = new Word(as("label", DEEP, { align: "center" }), "Shop photo"), lb = new Word(as("label", DEEP, { align: "center" }), "AI try-on"), ring = new Ring(16, FIB, 0.75);
  const phone = new Phone(s.env, 36), lp = new Word(as("text", DEEP), "Shop photo\nstays"), lh = new Word(as("text", WRONG), "Try-on\nheld back"), roll = new Roll(PAPER[7]);
  // Two more try-ons that wait for an answer. The third one is `b`.
  const others = [card(photo(s, striped(), "worn-a", "#f3f7ff"), 50, 60.25), card(photo(s, blocks, "worn-c", "#f3f7ff"), 50, 60.25)]; add.add(...others);
  add.add(small, three, a, b, la, lb, ring, phone, lp, lh, roll);
  return { room, update(t) {
    const up = go(t, reason + 0.1, 0.7), turn = go(t, reason + 0.35, 0.8);
    tags.forEach((g, i) => {
      const d = arrive(t, says[i]! - 0.32, 0.55), last = i === 2, x = 420 + i * 540, off = last ? 0 : up, out = last ? go(t, so - 0.1, 0.6) : 0; g.visible = d > 0 && off < 1 && out < 1;
      stand(g, last ? mix(x, 330, go(t, here - 0.55, 0.85)) : x, mix(-520, last ? mix(470, 262, go(t, here - 0.55, 0.85)) : 470, d) - off * 1200 - out * 1200, 1 + (last ? 6 * Math.sin(turn * Math.PI) : 0));
      const flip = last ? turn * Math.PI : 0; if (last) print(g.paper, "hand", flip > Math.PI / 2 ? 1 : 0);
      g.rotation.set(sway(t, says[i]! + 0.1, 0.12, 0.8, 1.5), flip > Math.PI / 2 ? flip - Math.PI : flip, sway(t, says[i]! + 0.05, 0.085, 0.75, 0.9) + (last ? sway(t, here - 0.1, 0.05, 0.75, 1) : 0)); g.scale.setScalar(last ? mix(0.8, 1, go(t, here - 0.55, 0.85)) : 0.8); g.string.scale.y = 3; g.string.position.y = 180;
    });
    three.show(t, T.at(6, "one of") - 0.1, says[0]! - 0.42, 960, 740); small.show(t, says[2]! + 0.35, reason, 960, 926);
    others.forEach((c, i) => { const k = arrive(t, p.start - 0.22 + i * 0.08, 0.85), o = go(t, reason + 0.05, 0.6); c.visible = o < 1; stand(c, 420 + i * 540, mix(-400, 236, k) - o * 800, 5); c.scale.setScalar(0.62); c.rotation.z = (1 - k) * 0.3 + (i ? -0.012 : 0.016); });
    // The print of the shop next to the one that the AI painted.
    const ka = arrive(t, here - 0.3, 0.9), kb = arrive(t, p.start - 0.06, 0.85), big = go(t, here - 0.5, 0.9), into = go(t, keeps - 0.55, 0.9), fall = clamp((t - never + 0.12) / 0.95), out = fall * fall;
    a.visible = ka > 0 && into < 1; stand(a, mix(mix(2500, 900, ka), 960, into), mix(505, 420, into), 1 + into * 12); a.scale.setScalar(mix(1.03, 0.72, into)); a.rotation.z = (1 - ka) * 0.4 - 0.015 * (1 - into);
    b.visible = kb > 0 && out < 1; stand(b, mix(mix(1500, 1510, big), 1560, into), mix(mix(-400, 236, kb), 505, big) + out * 1100, 5 + out * 20); b.scale.setScalar(mix(0.62, 1.03, big)); b.rotation.set(out * -0.5, 0, (1 - kb) * 0.3 + 0.02 + out * 0.5);
    la.show(t, here + 0.35, so + 0.1, 900, 902); lb.show(t, here + 0.5, never - 0.2, 1510, 902); ring.pop(t, redrawn - 0.05, b.position, 4, never - 0.15);
    const k = arrive(t, so - 0.1, 0.9); phone.visible = k > 0; stand(phone, 960, mix(1750, 530, k), 2); phone.scale.setScalar(1.1); phone.rotation.set(0, (1 - k) * 0.9 + sway(t, so + 0.3, 0.07, 0.5, 0.9), 0);
    page(phone.paper, { shop: good, title: "Orchard Fern Top" });
    lp.show(t, keeps + 0.35, 1e9, 292, 480); lh.show(t, never + 0.35, 1e9, 1290, 480);
    room.cam = { x: 0, y: 0, zoom: 1 + 0.02 * go(t, every, 6), yaw: 0, pitch: 0 }; roll.fall(t - p.end); void spring; void Group;
  } };
};
