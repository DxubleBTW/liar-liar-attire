/**
 * Makes the pictures for the project page: screens of the running site, and the drawings in docs/pictures/pictures.html.
 * It needs Google Chrome on a computer with a graphics card.
 *
 *   npm run build:project-page -- http://localhost:3000              everything
 *   npm run build:project-page -- http://localhost:3000 six-steps    only the named drawings, with the screens from last time
 */
import { mkdir, readFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { chromium, type Page } from "@playwright/test";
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
const browser = await chromium.launch({ channel: "chrome", args: ["--use-angle=d3d11", "--enable-gpu", "--ignore-gpu-blocklist"] });

const press = (page: Page, selector: string): Promise<void> => page.evaluate((s) => document.querySelector<HTMLElement>(s)!.click(), selector);
/** Opens a page of the site, gets it ready and keeps the picture for the drawings. */
async function cut(name: string, where: string, size: typeof WIDE, ready?: (page: Page) => Promise<void>): Promise<void> {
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

async function emptyShirt(): Promise<void> {
  const page = await browser.newPage({ viewport: WIDE, deviceScaleFactor: 2.5 });
  await page.goto(`${site}/shirt`);
  await page.waitForTimeout(SETTLED);
  await page.addStyleTag({ content: ".room, header { display: none !important } html, body { background: transparent !important }" });
  await page.locator(".live-shirt").first().screenshot({ path: path.join(cuts, "shirt.png"), omitBackground: true });
  await page.close();
}

if (!only.length) {
  await Promise.all([
    emptyShirt(),
    cut("stage-found", "/", WIDE, async (page) => {
      await page.addStyleTag({ content: ".scene, .scene *, .film-row *, .cue, .cue *, header, header * { visibility: hidden !important }" });
      await scene(4)(page);
      // The lamp follows the pointer. The squares flash now and then, and three seconds in they are calm.
      await page.mouse.move(840, 300);
      await press(page, ".scene-wrong .finds-row .chip");
      await page.waitForTimeout(3000);
    }),
    cut("home", "/", WIDE, firstTab),
    cut("tel-home", "/", PHONE, firstTab),
    cut("held", `${CHECK}/orchard-check-top/m4`, WIDE),
    cut("shirt-m4", `${CHECK}/shirt/m4`, WIDE),
    cut("changes", CHECK, WIDE, async (page) => {
      await page.getByRole("heading", { name: "What changed since the last check" }).evaluate((h) => window.scrollTo(0, h.getBoundingClientRect().top + window.scrollY - 90));
      await page.waitForTimeout(1500);
    }),
    cut("tel-check", CHECK, PHONE),
    cut("tel-held", `${CHECK}/orchard-check-top/m4`, PHONE),
    cut("tel-shop", "/shop", PHONE),
    ...([["halfmoon-logo-tee", "m1"], ["boxy-block-tee", "m4"], ["orchard-check-top", "m4"]] as const).map(([product, person]) => cut(`gate-${product}`, `/shop/${product}?on=${person}`, PHONE)),
  ]);
  await Promise.all(["home", "held", "shirt-m4", "changes"].map((name) => sharp(path.join(cuts, `${name}.png`)).jpeg({ quality: 86, mozjpeg: true }).toFile(path.join(out, `screen-${name}.jpg`))));
}

const page = await browser.newPage({ viewport: WIDE, deviceScaleFactor: 2 });
page.on("pageerror", (error) => { throw error; });
await page.route("http://pictures.test/**", async (route) => {
  const { pathname } = new URL(route.request().url());
  await route.fulfill({ path: pathname.startsWith("/cuts/") ? path.join(cuts, pathname.slice(6)) : `.${pathname}` });
});
await page.goto("http://pictures.test/docs/pictures/pictures.html");
await page.waitForSelector("body[data-ready]");
await page.waitForLoadState("networkidle");
for (const name of await page.locator(".pic").evaluateAll((all) => all.map((one) => one.id))) {
  if (only.length && !only.includes(name)) continue;
  const spills = await page.locator(`#${name}`).evaluate((pic) => [...pic.querySelectorAll<HTMLElement>("p, h2, h3, .panel")].filter((e) => { const a = e.getBoundingClientRect(), b = pic.getBoundingClientRect(); return a.right > b.right - 20 || a.bottom > b.bottom - 14 || e.scrollHeight > e.clientHeight + 6 && e.className === "panel"; }).map((e) => e.textContent!.trim().slice(0, 60)));
  const file = path.join(out, `${name}.jpg`);
  await sharp(await page.locator(`#${name}`).screenshot()).jpeg({ quality: 86, mozjpeg: true }).toFile(file);
  console.log(name, `${Math.round((await readFile(file)).length / 1024)} KB`, ...spills.map((s) => `\n  too long: ${s}`));
}
await browser.close();
