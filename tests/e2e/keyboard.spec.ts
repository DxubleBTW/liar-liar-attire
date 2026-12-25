/** Keyboard users: the skip link, the scenes, the shirt, and a focus ring they can see. */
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
  await expect(page.getByRole("link", { name: "Check a product", exact: true })).toBeFocused();
});

test("one key press on / moves one scene, and the tabs work with the arrow keys", async ({ page }) => {
  only("desktop");
  await page.goto("/");
  await expect(page.locator(".film")).toHaveAttribute("data-state", /running|flat/);
  const here = page.getByRole("navigation", { name: "Scenes" }).locator('[aria-current="step"]');
  await expect(here).toHaveAttribute("href", "#loose");
  await page.keyboard.press("ArrowDown");
  await expect(here).toHaveAttribute("href", "#shirt");

  const tab = (name: string) => page.getByRole("tab", { name, exact: true });
  await tab("Place").focus();
  await page.keyboard.press("ArrowRight");
  await expect(tab("Number")).toBeFocused();
  await expect(tab("Number")).toHaveAttribute("aria-selected", "true");
  await expect(page.getByText("They run from 1 to 28. Any other number is made up.")).toBeVisible();

  // Holding a key must not rush through the scenes.
  await page.waitForTimeout(450);
  await page.keyboard.press("ArrowUp");
  await expect(here).toHaveAttribute("href", "#loose");
});

test("the questions on / open and close from the keyboard, one at a time", async ({ page }) => {
  only("desktop");
  await page.goto("/");
  await page.getByRole("navigation", { name: "Scenes" }).getByRole("link").nth(7).click();
  const first = page.locator("summary", { hasText: "Do I have to print the shirt?" });
  await expect(first).toBeVisible();
  await first.focus();
  await page.keyboard.press("Enter");
  await expect(page.getByText(/^No\. It is a picture\./)).toBeVisible();
  await page.keyboard.press("Tab");
  await page.keyboard.press("Enter");
  await expect(page.getByText(/^A preview that passed, or your normal product photo\./)).toBeVisible();
  await expect(page.getByText(/^No\. It is a picture\./)).toBeHidden();
});

test("the squares on /shirt are one tab stop, and the arrow keys move between them", async ({ page }) => {
  only("desktop");
  await page.goto("/shirt");
  const square = (name: string) => page.getByRole("button", { name, exact: true });
  await square("Square 1, violet").focus();
  await page.keyboard.press("ArrowDown");
  await page.keyboard.press("ArrowRight");
  await expect(square("Square 6, black")).toBeFocused();
  await page.keyboard.press("Enter");
  await expect(square("Square 6, black")).toHaveAttribute("aria-pressed", "false");
  await expect(page.getByText("It was black, in row 2, second from the left.")).toBeVisible();
  await page.keyboard.press("Tab");
  await expect(page.getByRole("button", { name: /^Square / }).and(page.locator(":focus"))).toHaveCount(0);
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
