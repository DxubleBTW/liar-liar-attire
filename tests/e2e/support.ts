/** Small helpers the end-to-end specs share. */
import AxeBuilder from "@axe-core/playwright";
import { test, type Page } from "@playwright/test";

export type ProjectName = "phone" | "tablet" | "desktop";

/** Skips the running test unless it runs in one of these projects. */
export function only(...names: readonly ProjectName[]): void {
  const current = test.info().project.name;
  test.skip(!names.some((n) => n === current), `Runs on ${names.join(" and ")} only`);
}

/** Collects console errors and uncaught page errors from now on. */
export function watchProblems(page: Page, allowed: readonly RegExp[] = []): string[] {
  const found: string[] = [];
  page.on("console", (message) => {
    if (message.type() === "error" && !allowed.some((a) => a.test(message.text()))) found.push(`console error: ${message.text()}`);
  });
  page.on("pageerror", (error) => found.push(`page error: ${error.message}`));
  return found;
}

const AXE_TAGS = ["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"];

/** Serious and critical axe findings, one line each: rule id, target, summary. */
export async function seriousAxeFindings(page: Page): Promise<string[]> {
  // Things that are still fading in have no final color yet.
  await page.waitForFunction(() => document.getAnimations().every((a) => a.playState !== "running" || a.timeline !== document.timeline || Number(a.effect?.getComputedTiming().endTime) > 3000));
  // nextjs-portal is the Next dev overlay. It is not part of the app and is never shipped.
  const result = await new AxeBuilder({ page }).withTags(AXE_TAGS).exclude("nextjs-portal").analyze();
  return result.violations
    .filter((v) => v.impact === "serious" || v.impact === "critical")
    .flatMap((v) => v.nodes.map((n) => `${v.id} (${v.impact}) at ${n.target.join(" ")}: ${(n.failureSummary ?? v.help).replace(/\s+/g, " ")}`));
}

/** How far the page reaches past the window sideways. */
export const sideways = (page: Page): Promise<{ scrollWidth: number; innerWidth: number }> =>
  page.evaluate(() => ({ scrollWidth: document.documentElement.scrollWidth, innerWidth: window.innerWidth }));

/** Verdict words as they appear in the matrix cell links, e.g. "Harbor Stripe Tee on Person A: By hand". */
export const CELL_LINK = /: (Safe|Warning|By hand)/;

/** Reads one field of a parsed JSON reply without trusting its shape. */
export function field(value: unknown, key: string): unknown {
  return typeof value === "object" && value !== null && key in value ? (value as Record<string, unknown>)[key] : undefined;
}

export function textField(value: unknown, key: string): string {
  const found = field(value, key);
  if (typeof found !== "string") throw new Error(`Expected "${key}" to be text, got ${JSON.stringify(found)}`);
  return found;
}
