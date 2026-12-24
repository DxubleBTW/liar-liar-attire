/** Every page, at every size: one h1, no sideways scroll, no errors, no serious accessibility problems. */
import { expect, test, type Locator, type Page } from "@playwright/test";
import { CELL_LINK, seriousAxeFindings, sideways, watchProblems } from "./support";

async function hrefFrom(page: Page, from: string, pick: (page: Page) => Locator): Promise<string> {
  await page.goto(from);
  const href = await pick(page).first().getAttribute("href");
  if (!href) throw new Error(`No link to follow on ${from}`);
  return href;
}

interface Target { name: string; path: string | ((page: Page) => Promise<string>); missing?: boolean }

const TARGETS: readonly Target[] = [
  { name: "home", path: "/" },
  { name: "first sample check", path: "/audits/sample-first" },
  { name: "updated sample check", path: "/audits/sample-update" },
  { name: "cell page from the matrix", path: (page) => hrefFrom(page, "/audits/sample-update", (p) => p.getByRole("link", { name: CELL_LINK })) },
  { name: "real check", path: "/audits/clothsy-real" },
  { name: "real cell page", path: (page) => hrefFrom(page, "/audits/clothsy-real", (p) => p.getByRole("link", { name: CELL_LINK })) },
  { name: "real test shirt", path: "/audits/clothsy-real/shirt/p1" },
  { name: "new check", path: "/audits/new" },
  { name: "shop", path: "/shop" },
  { name: "product page", path: (page) => hrefFrom(page, "/shop", (p) => p.getByRole("main").locator('a[href^="/shop/"]')) },
  { name: "test shirt", path: "/shirt" },
  { name: "method", path: "/method" },
  { name: "try one photo", path: "/try" },
  { name: "unknown address", path: "/no-such-page-here", missing: true },
];

for (const target of TARGETS) {
  test(`${target.name}: one h1, no sideways scroll, no errors, no serious axe findings`, async ({ page }) => {
    const path = typeof target.path === "string" ? target.path : await target.path(page);
    // The browser logs the 404 of a missing page as a console error. That line is expected there and nowhere else.
    const problems = watchProblems(page, target.missing ? [/the server responded with a status of 404/] : []);

    const response = await page.goto(path);
    if (target.missing) expect.soft(response?.status(), "an unknown address answers 404").toBe(404);
    else expect.soft(response?.ok(), `${path} answered ${response?.status()}`).toBe(true);
    await page.waitForLoadState("networkidle");

    await expect.soft(page.locator("h1"), `${path} has exactly one h1`).toHaveCount(1);
    const { scrollWidth, innerWidth } = await sideways(page);
    expect.soft(scrollWidth, `${path} is ${scrollWidth}px wide in a ${innerWidth}px window`).toBeLessThanOrEqual(innerWidth);
    expect.soft(problems, `${path}:\n${problems.join("\n")}`).toEqual([]);
    const findings = await seriousAxeFindings(page);
    expect.soft(findings, `${path}:\n${findings.join("\n")}`).toEqual([]);
  });
}
