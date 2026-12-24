/** A shop worker runs their own small check, overrules one verdict, then deletes the check. */
import { expect, test, type Locator } from "@playwright/test";
import { CELL_LINK, only } from "./support";

/** Ticks the first n boxes and clears the rest. */
async function pickFirst(boxes: Locator, n: number): Promise<void> {
  const count = await boxes.count();
  for (let i = 0; i < count; i++) await boxes.nth(i).setChecked(i < n);
}

test("run a check on 2 products and 2 mannequins, overrule one cell, then delete the check", async ({ page }) => {
  only("desktop");
  // The check itself may take up to 120 s. The steps around it need time too.
  test.setTimeout(240_000);

  await page.goto("/audits/new");
  await pickFirst(page.getByRole("group", { name: "Products" }).getByRole("checkbox"), 2);
  await pickFirst(page.getByRole("group", { name: "People" }).getByRole("checkbox"), 2);
  // 2 people x (test shirt + plain shirt + 2 products).
  await expect(page.getByText(/^8 simulated pictures\./)).toBeVisible();
  await page.getByRole("button", { name: "Start the check" }).click();

  await page.waitForURL(/\/audits\/(?!new\b)[^/?#]+$/);
  const address = new URL(page.url()).pathname;
  const progress = page.getByText(/^Dressing and checking: \d+ of \d+ pictures done\.$/);
  await expect(progress).toBeVisible();
  await expect(progress).toBeHidden({ timeout: 120_000 });
  await expect(page.getByRole("link", { name: CELL_LINK })).toHaveCount(4);
  await expect(page.getByRole("link", { name: /not checked yet/ })).toHaveCount(0);

  // Overrule the first cell with a verdict that differs from ours.
  const cell = page.getByRole("link", { name: CELL_LINK }).first();
  const ours = CELL_LINK.exec((await cell.getAttribute("aria-label")) ?? "")?.[1];
  const theirs = ours === "Check by hand" ? "Safe to show" : "Check by hand";
  const note = "Looked at it closely in the end-to-end test.";
  await cell.click();
  await expect(page).toHaveURL(new RegExp(`${address}/[^/]+/[^/]+$`));

  await page.getByRole("button", { name: "Decide differently" }).click();
  await page.getByRole("radio", { name: theirs }).check();
  await page.getByRole("textbox", { name: "Why?" }).fill(note);
  await page.getByRole("button", { name: "Save decision" }).click();
  const decided = page.getByText(`Decided by a person: ${theirs.toLowerCase()}`);
  await expect(decided).toBeVisible();
  await expect(page.getByText(note)).toBeVisible();

  await page.reload();
  await expect(decided).toBeVisible();
  await expect(page.getByText(note)).toBeVisible();

  await page.getByRole("link", { name: /^Back to / }).click();
  await expect(page).toHaveURL(new RegExp(`${address}$`));
  await page.getByRole("button", { name: "Delete this check" }).click();
  await page.getByRole("button", { name: "Delete it" }).click();
  await page.waitForURL(/\/audits\/new$/);

  const gone = await page.goto(address);
  expect(gone?.status()).toBe(404);
  await expect(page.getByRole("heading", { level: 1, name: "This page is missing" })).toBeVisible();
});
