// Pictures of the film at some moments, on one sheet. node shots.mjs out.jpg [--cols=3] [--wide=960] [--samples=12] 0.5 1.2 12.4-14@0.5 ...
import { bundle } from "@remotion/bundler"; import { openBrowser, renderStill, selectComposition } from "@remotion/renderer"; import sharp from "sharp"; import { mkdirSync } from "node:fs"; import path from "node:path";
const [, , out, ...rest] = process.argv, opt = Object.fromEntries(rest.filter((a) => a.startsWith("--")).map((a) => a.slice(2).split("="))), cols = +(opt.cols ?? 3), wide = +(opt.wide ?? 960);
const times = rest.filter((a) => !a.startsWith("--")).flatMap((a) => { const m = a.match(/^([\d.]+)-([\d.]+)@([\d.]+)$/); if (!m) return [+a]; const r = []; for (let t = +m[1]; t <= +m[2] + 1e-6; t += +m[3]) r.push(+t.toFixed(3)); return r; });
const chromiumOptions = { gl: "angle" }, t0 = Date.now();
const serveUrl = await bundle({ entryPoint: path.resolve("src/index.ts"), rspack: true });
const tabs = Math.min(4, times.length), browsers = await Promise.all(Array.from({ length: tabs }, () => openBrowser("chrome", { chromiumOptions })));
const inputProps = { spoken: {}, samples: +(opt.samples ?? 12), captions: opt.captions !== "0" };
const composition = await selectComposition({ serveUrl, id: "Film", inputProps, puppeteerInstance: browsers[0], chromiumOptions }), big = [];
let next = 0; await Promise.all(browsers.map(async (b) => { while (next < times.length) { const i = next++; const { buffer } = await renderStill({ composition, serveUrl, inputProps, puppeteerInstance: b, chromiumOptions, frame: Math.min(composition.durationInFrames - 1, Math.round(times[i] * 60)), imageFormat: "png", output: null, onBrowserLog: (l) => { if (l.type === "error" || /GPU:/.test(l.text)) console.log(times[i], l.text.slice(0, 600)); } }); big[i] = buffer; } }));
await Promise.all(browsers.map((b) => b.close({ silent: true })));
const h = Math.round((wide * 9) / 16), rows = Math.ceil(times.length / cols), gap = 6;
const tiles = await Promise.all(big.map((b, i) => sharp(b).resize(wide, h).composite([{ input: Buffer.from(`<svg width="90" height="26"><rect width="74" height="24" fill="#000a"/><text x="6" y="18" font-size="16" font-family="Arial" fill="#fff">${times[i].toFixed(2)}</text></svg>`), left: 0, top: 0 }]).png().toBuffer()));
mkdirSync(path.dirname(path.resolve(out)), { recursive: true });
await sharp({ create: { width: cols * wide + (cols - 1) * gap, height: rows * h + (rows - 1) * gap, channels: 3, background: "#222" } }).composite(tiles.map((input, i) => ({ input, left: (i % cols) * (wide + gap), top: Math.floor(i / cols) * (h + gap) }))).jpeg({ quality: 90 }).toFile(out);
console.log(`${times.length} pictures, ${((Date.now() - t0) / 1000).toFixed(0)} s, film ${(composition.durationInFrames / 60).toFixed(1)} s`); process.exit(0);
