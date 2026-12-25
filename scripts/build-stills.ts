/**
 * Takes the still pictures of the first page: every scene, every tab, wide and tall.
 * It needs the site running and Google Chrome on a computer with a graphics card.
 *
 *   npm run build:stills -- http://localhost:3000
 */
import { mkdir, rm } from "node:fs/promises";
import path from "node:path";
import { chromium, type Page } from "@playwright/test";
import sharp from "sharp";
import { CHAPTERS } from "../src/ui/film/chapters";
import { SHAPES, stillName, STILLS } from "../src/ui/film/stills";

const url = process.argv[2] ?? "http://localhost:3000";
const out = path.join("public", STILLS);
const TABS: Record<string, number> = { shirt: 3, repaint: 3, clothes: 3, verdicts: 3, blind: 3 };
/** Long enough for every square to land. */
const SETTLED = 4200;

const press = (page: Page, selector: string): Promise<void> => page.evaluate((s) => document.querySelector<HTMLElement>(s)!.click(), selector);

async function take(page: Page, shape: keyof typeof SHAPES, scenes: readonly number[]): Promise<void> {
  await page.goto(url);
  await page.waitForSelector('.film[data-state="running"]', { timeout: 30_000 });
  // The words keep their place, because the stage draws around them.
  await page.addStyleTag({ content: ".scene, .scene *, .film-row *, .cue, .cue *, header, header * { visibility: hidden !important }" });
  const save = async (name: string): Promise<void> => {
    await sharp(await page.screenshot()).webp({ quality: 66, effort: 6 }).toFile(path.join(out, shape, `${name}.webp`));
  };
  for (const n of scenes) {
    const { id } = CHAPTERS[n]!;
    await press(page, `.film-row li:nth-child(${n + 1}) a`);
    for (let tab = 0; tab < (TABS[id] ?? 1); tab++) {
      if (TABS[id]) await press(page, `#${id}-title ~ .scene-notes [role=tab]:nth-of-type(${tab + 1})`);
      await page.waitForTimeout(SETTLED);
      if (id === "clothes") {
        // The shirt turns to the AI's side by itself.
        await save(stillName(id, tab, true));
        await press(page, ".scene-clothes .scene-notes > .chip");
        await page.waitForTimeout(SETTLED / 2);
      }
      await save(stillName(id, tab, false));
      if (id === "wrong") {
        await press(page, ".scene-wrong .finds-row .chip");
        await page.waitForTimeout(SETTLED);
        await save(stillName(id, tab, true));
      }
    }
  }
}

await rm(out, { recursive: true, force: true });
const browser = await chromium.launch({ channel: "chrome", args: ["--use-angle=d3d11", "--enable-gpu", "--ignore-gpu-blocklist"] });
const parts = [[0, 1, 2, 3], [4, 5], [6, 7, 8]];
await Promise.all((["wide", "tall"] as const).flatMap((shape) => parts.map(async (scenes) => {
  await mkdir(path.join(out, shape), { recursive: true });
  const page = await browser.newPage({ viewport: SHAPES[shape], deviceScaleFactor: shape === "tall" ? 2 : 1 });
  await take(page, shape, scenes);
  await page.close();
})));
await browser.close();
console.log(`Saved to ${out}`);
