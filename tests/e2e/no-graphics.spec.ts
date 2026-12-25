/** Computers without a graphics chip get a still picture of every scene. The test browser is one of them. */
import { expect, test, type Page } from "@playwright/test";

const newest = (page: Page) => page.locator(".film-still img").last();

test("without a graphics chip, every scene shows its picture and the buttons change it", async ({ page }) => {
  await page.goto("/");
  await expect(page.locator(".film")).toHaveAttribute("data-state", "flat");
  await expect(newest(page)).toHaveAttribute("src", /loose-0\.webp$/);

  const scenes = page.getByRole("navigation", { name: "Scenes" }).getByRole("link");
  // A phone shows the row of scenes from the second one on.
  await page.keyboard.press("PageDown");
  await scenes.nth(3).click();
  await expect(page.getByText("Three squares changed. Can you see which?", { exact: false })).toBeVisible();
  await page.getByRole("button", { name: "Show me" }).click();
  await expect(page.getByText("14 came back as 41. We never printed a 41.")).toBeVisible();
  await expect(newest(page)).toHaveAttribute("src", /wrong-0-turned\.webp$/);

  await scenes.nth(4).click();
  await page.getByRole("tab", { name: "Stripes" }).click();
  await page.getByRole("button", { name: "See the AI try-on" }).click();
  await expect(newest(page)).toHaveAttribute("src", /clothes-2-turned\.webp$/);
  await expect(newest(page)).toHaveAttribute("data-on", "true");
  expect(await newest(page).evaluate((el) => (el as HTMLImageElement).naturalWidth)).toBeGreaterThan(300);
});
