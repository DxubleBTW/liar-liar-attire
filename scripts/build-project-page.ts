/**
 * Makes the pictures for the project page. It takes screens of the running site, then docs/pictures/diagrams.py draws
 * around them with a pen on white paper. It needs Google Chrome on a computer with a graphics card, and Python 3.
 *
 *   npm run build:project-page -- http://localhost:3000              everything
 *   npm run build:project-page -- http://localhost:3000 six-steps    only the named drawings, with the screens from last time
 */
import { spawnSync } from "node:child_process";
import { mkdir, mkdtemp, readdir } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { type Browser, chromium, type Page } from "@playwright/test";
import sharp from "sharp";

const site = process.argv[2] ?? "http://localhost:3000";
const only = process.argv.slice(3);
const out = "public/pictures";
const cuts = path.join(os.tmpdir(), "liar-liar-attire-cuts");
const WIDE = { width: 1500, height: 1000 }, PHONE = { width: 390, height: 844 };
const CHECK = "/audits/sample-update";
/** Long enough for every square to land and every title to correct itself. */
const SETTLED = 4500;

await Promise.all([out, cuts].map((folder) => mkdir(folder, { recursive: true })));
const press = (page: Page, selector: string): Promise<void> => page.evaluate((s) => document.querySelector<HTMLElement>(s)!.click(), selector);
/** Opens a page of the site, gets it ready and keeps the picture for the drawings. */
async function cut(browser: Browser, name: string, where: string, size: typeof WIDE, ready?: (page: Page) => Promise<void>): Promise<void> {
  const page = await browser.newPage({ viewport: size, deviceScaleFactor: size === PHONE ? 3 : 2 });
  await page.goto(site + where);
  await page.waitForTimeout(SETTLED);
  await ready?.(page);
  await page.screenshot({ path: path.join(cuts, `${name}.png`) });
  await page.close();
}
/** The scene on the first page, by its place in the row of small squares. */
const scene = (n: number) => async (page: Page): Promise<void> => {
  await page.waitForSelector('.film[data-state="running"]');
  await press(page, `.film-row li:nth-child(${n}) a`);
  await page.waitForTimeout(SETTLED);
};
const firstTab = async (page: Page): Promise<void> => {
  await scene(2)(page);
  await page.locator(".scene-shirt [role=tab]").first().click();
  await page.waitForTimeout(SETTLED);
};

if (!only.length) {
  const browser = await chromium.launch({ channel: "chrome", args: ["--use-angle=d3d11", "--enable-gpu", "--ignore-gpu-blocklist"] });
  await Promise.all([
    cut(browser, "home", "/", WIDE, firstTab),
    cut(browser, "tel-home", "/", PHONE, firstTab),
    cut(browser, "held", `${CHECK}/orchard-check-top/m4`, WIDE),
    cut(browser, "tel-check", CHECK, PHONE),
    cut(browser, "tel-held", `${CHECK}/orchard-check-top/m4`, PHONE),
    cut(browser, "tel-shop", "/shop", PHONE),
  ]);
  await browser.close();
}

const drawn = await mkdtemp(path.join(os.tmpdir(), "liar-liar-attire-drawn-"));
const drawing = spawnSync("python", ["-X", "utf8", "docs/pictures/diagrams.py", drawn, ...only], { stdio: "inherit" });
if (drawing.status !== 0) throw new Error("The drawings have a problem. See the list above.");
await Promise.all((await readdir(drawn)).map((file) => sharp(path.join(drawn, file)).resize(2400).jpeg({ quality: 82, mozjpeg: true }).toFile(path.join(out, file.replace(".png", ".jpg")))));
