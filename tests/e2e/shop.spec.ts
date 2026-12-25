/** The sample shop shows only what the gate allows, and says why. */
import { expect, test } from "@playwright/test";
import { only } from "./support";

test("dressing the whole shop turns over only the previews that passed", async ({ page }) => {
  only("desktop", "phone");
  await page.goto("/shop");
  const turned = page.locator('.shop-flip[data-turned="true"]');
  await page.getByRole("button", { name: /Person A/ }).click();
  await expect(page.getByText("Person A: 5 shown, 0 with a note, 1 held back.")).toBeVisible();
  await expect(turned).toHaveCount(5);
  await page.getByRole("button", { name: /Person E/ }).click();
  await expect(page.getByText("Person E: 0 shown, 0 with a note, 6 held back.")).toBeVisible();
  await expect(turned).toHaveCount(0);
});

test("a product remembers the person and explains the note to the shop, not to the shopper", async ({ page }) => {
  only("desktop", "phone");
  await page.goto("/shop");
  await page.getByRole("button", { name: /Person B/ }).click();
  await expect(page.getByText(/^Person B: /)).toBeVisible();
  await page.getByRole("link", { name: /Everyday Tee, Ochre/ }).click();
  await expect(page).toHaveURL(/\/shop\/everyday-ochre-tee\?on=m2$/);
  await expect(page.getByText("AI preview. The color may look different in person.")).toBeVisible();
  await expect(page.getByRole("complementary").getByText("The yellow came out closer to green.")).toBeVisible();
});

test("the checks on /method play by themselves until somebody takes over", async ({ page }) => {
  only("desktop");
  await page.goto("/method");
  const open = page.getByRole("tab", { selected: true });
  await expect(open).toHaveText("Squares");
  await expect(open).toHaveText("Order", { timeout: 9000 });
  await page.getByRole("tab", { name: "Color", exact: true }).click();
  await expect(page.getByText("Every green square turned teal.")).toBeVisible();
  await page.waitForTimeout(4200);
  await expect(open).toHaveText("Color");
});
