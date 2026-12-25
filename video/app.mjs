// Records one take of the app that is online: pick clothes, start the check, see the verdicts. node video/app.mjs <out folder>
import { chromium } from "playwright"; import { mkdirSync, writeFileSync } from "node:fs";
const out = process.argv[2], w = 1280, h = 760; mkdirSync(out, { recursive: true });
const b = await chromium.launch({ channel: "chrome", args: ["--use-angle=d3d11", "--enable-gpu", "--ignore-gpu-blocklist", "--mute-audio"] }), c = await b.newContext({ viewport: { width: w, height: h }, deviceScaleFactor: 1.5 }), p = await c.newPage();
// A picture of the pointer, since the recorder leaves the real one out.
await p.addInitScript(() => addEventListener("DOMContentLoaded", () => { const i = document.createElement("div"); i.innerHTML = '<svg width="30" height="34" viewBox="0 0 30 34"><path d="M3 2v24l6.4-5.6 4.2 9.6 4.6-2-4.2-9.4H23z" fill="#fff" stroke="#10163a" stroke-width="2" stroke-linejoin="round"/></svg>'; i.style.cssText = "position:fixed;left:0;top:0;z-index:99999;pointer-events:none;transform:translate(900px,620px)"; document.documentElement.append(i); addEventListener("mousemove", (e) => { i.style.transform = `translate(${e.clientX - 3}px,${e.clientY - 2}px)`; }, true); }));
await p.goto("https://liar-liar-attire.pages.dev/audits/new", { waitUntil: "networkidle" }); await p.evaluate(() => scrollTo(0, 380)); await p.waitForTimeout(900);
const cdp = await c.newCDPSession(p), frames = [], marks = []; let t0 = 0;
cdp.on("Page.screencastFrame", (e) => { t0 ||= e.metadata.timestamp; const f = `${String(frames.length).padStart(5, "0")}.jpg`; writeFileSync(`${out}/${f}`, Buffer.from(e.data, "base64")); frames.push([f, +(e.metadata.timestamp - t0).toFixed(3), Math.round(e.metadata.scrollOffsetY ?? 0)]); cdp.send("Page.screencastFrameAck", { sessionId: e.sessionId }).catch(() => {}); });
const mark = (n) => { marks.push([n, frames.at(-1)?.[1] ?? 0]); console.log(n, frames.at(-1)?.[1]); };
await cdp.send("Page.startScreencast", { format: "jpeg", quality: 92, everyNthFrame: 1, maxWidth: w * 1.5, maxHeight: h * 1.5 });
let at = [900, 620]; const glide = async (x, y, ms) => { const [a, d] = at, s = performance.now(); for (;;) { const t = Math.min(1, (performance.now() - s) / ms), k = t * t * (3 - 2 * t); await p.mouse.move(a + (x - a) * k, d + (y - d) * k - Math.sin(k * Math.PI) * 24); if (t >= 1) break; await p.waitForTimeout(8); } at = [x, y]; };
const over = async (l, dx = 0.5, dy = 0.5) => { const q = await l.boundingBox(); return [q.x + q.width * dx, q.y + q.height * dy]; };
await glide(880, 600, 300);
for (const name of ["Fern Print Top", "Everyday Tee, Ochre", "Boxy Block Tee"]) { const l = p.locator("label", { hasText: name }).first(); await glide(...(await over(l, 0.55, 0.5)), 420); await p.mouse.down(); await p.mouse.up(); mark(name); await p.waitForTimeout(260); }
const start = p.getByRole("button", { name: /start the check/i }); await p.waitForTimeout(300); await glide(...(await over(start, 0.6, 0.55)), 650); await p.waitForTimeout(150); await p.mouse.down(); await p.mouse.up(); mark("start");
await p.waitForURL(/\/audits\/(?!new)/, { timeout: 60000 }); mark("run page"); await p.waitForTimeout(1500);
await p.waitForFunction(() => !/Dressing and checking/.test(document.body.innerText), null, { timeout: 200000, polling: 100 }).catch(() => mark("never finished")); mark("verdicts"); await p.waitForTimeout(3500); mark("end");
await cdp.send("Page.stopScreencast"); writeFileSync(`${out}/frames.json`, JSON.stringify({ frames, marks, url: p.url() })); console.log(frames.length, "frames", p.url()); await b.close();
