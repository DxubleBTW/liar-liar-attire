/** Keyboard users: the skip link, the tape scan, and a focus ring they can see. */
import { expect, test } from "@playwright/test";
import { only } from "./support";

test("the first Tab on / reaches the skip link, and it moves focus into the page", async ({ page }) => {
  only("desktop");
  await page.goto("/");
  await page.keyboard.press("Tab");
  const skip = page.getByRole("link", { name: "Skip to the page" });
  await expect(skip).toBeFocused();
  // Screen-reader-only text is a 1px box. Once focused, the link must be big enough to see.
  expect((await skip.boundingBox())?.width ?? 0).toBeGreaterThan(20);

  await page.keyboard.press("Enter");
  await expect(page).toHaveURL(/#main$/);
  await expect(page.locator("main")).toBeFocused();
  await page.keyboard.press("Tab");
  await expect(page.getByRole("link", { name: "Open the sample check", exact: true })).toBeFocused();
});

test("the tape scan on / works with the keyboard alone", async ({ page }) => {
  only("desktop");
  await page.goto("/");
  const tape = page.getByRole("slider", { name: "Drag the tape across the shirt" });
  for (let i = 0; i < 30 && !(await tape.evaluate((el) => el === document.activeElement)); i++) await page.keyboard.press("Tab");
  await expect(tape).toBeFocused();

  // End first: it always changes the value, which stops the opening sweep before the smaller steps.
  await page.keyboard.press("End");
  await expect(tape).toHaveValue("100");
  await page.keyboard.press("Home");
  await expect(tape).toHaveValue("0");
  await expect(page.getByText(/^0 of \d+ squares checked\.$/)).toBeVisible();
  await page.keyboard.press("ArrowRight");
  await expect(tape).toHaveValue("1");

  await page.keyboard.press("End");
  await expect(page.getByText(/^(\d+) of \1 squares checked\.$/)).toBeVisible();
  const more = page.getByRole("link", { name: "See the whole check" });
  await page.keyboard.press("Tab");
  await expect(more).toBeFocused();
  await page.keyboard.press("Enter");
  await expect(page).toHaveURL(/\/audits\/sample-update\/shirt\/m4$/);
});

test("each of the first 25 tab stops on / shows a visible focus style", async ({ page }) => {
  only("desktop");
  await page.goto("/");
  await page.waitForLoadState("networkidle");
  const unseen: string[] = [];
  let checked = 0;
  for (let stop = 1; stop <= 25; stop++) {
    await page.keyboard.press("Tab");
    const look = await page.evaluate(() => {
      const el = document.activeElement;
      // Body means focus wrapped past the end. nextjs-portal is the dev overlay, which is never shipped.
      if (!(el instanceof HTMLElement || el instanceof SVGElement) || el === document.body || el.tagName.toLowerCase() === "nextjs-portal") return null;
      const style = (): { outline: string; shadow: string; drawn: boolean } => {
        const s = getComputedStyle(el);
        return { outline: `${s.outlineStyle} ${s.outlineWidth} ${s.outlineColor}`, shadow: s.boxShadow, drawn: (s.outlineStyle !== "none" && parseFloat(s.outlineWidth) > 0) || s.boxShadow !== "none" };
      };
      const on = style();
      el.blur();
      const off = style();
      el.focus();
      const name = (el.getAttribute("aria-label") ?? el.textContent ?? "").replace(/\s+/g, " ").trim().slice(0, 50);
      return { what: `${el.tagName.toLowerCase()} "${name}"`, on, off };
    });
    if (!look) continue;
    checked++;
    const changed = look.on.outline !== look.off.outline || look.on.shadow !== look.off.shadow;
    if (!look.on.drawn || !changed) unseen.push(`stop ${stop}: ${look.what} (focused: ${look.on.outline} / ${look.on.shadow}; unfocused: ${look.off.outline} / ${look.off.shadow})`);
  }
  expect(checked, "tab stops that landed on page elements").toBeGreaterThan(0);
  expect(unseen, unseen.join("\n")).toEqual([]);
});
