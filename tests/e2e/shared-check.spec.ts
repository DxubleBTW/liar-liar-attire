/** A check can be shared for reading. Only the browser that started it can decide or delete. */
import { expect, test } from "@playwright/test";
import { field, only, textField } from "./support";

test("the owner decides, a reader only reads", async ({ page, browser, baseURL }) => {
  only("desktop");
  const created = await page.request.post("/api/audits", {
    data: { name: "Shared check", mode: "simulated", scenario: "first", productIds: ["harbor-stripe-tee"], personIds: ["m1"], repeats: 1, control: false },
  });
  expect(created.status()).toBe(201);
  const id = textField(field(await created.json(), "audit"), "id");
  await page.goto(`/audits/${id}`);
  // The speed of the try-ons, shown once the check is done.
  await expect(page.getByText("Usually")).toBeVisible({ timeout: 40_000 });
  await expect(page.getByText(/pictures done/)).toHaveCount(0, { timeout: 40_000 });
  await expect(page.getByText("Only this browser can change decisions or delete it.", { exact: false })).toBeVisible();
  await expect(page.getByRole("button", { name: "Delete this check" })).toBeVisible();

  const cell = `/audits/${id}/harbor-stripe-tee/m1`;
  const guest = await browser.newContext({ ...(baseURL ? { baseURL } : {}) });
  const reader = await guest.newPage();
  await reader.goto(`/audits/${id}`);
  await expect(reader.getByText("You are reading a shared check.", { exact: false })).toBeVisible();
  await expect(reader.getByRole("button", { name: "Delete this check" })).toHaveCount(0);
  await reader.goto(cell);
  await expect(reader.getByRole("button", { name: "Decide differently" })).toHaveCount(0);
  const refused = await guest.request.delete(`/api/audits/${id}`);
  expect(refused.status()).toBe(403);
  await guest.close();

  await page.goto(cell);
  await page.getByRole("button", { name: "Decide differently" }).click();
  await page.getByRole("radio", { name: "Check by hand" }).check();
  await page.getByLabel("Why?").fill("Waiting for the photo team");
  await page.getByRole("button", { name: "Save decision" }).click();
  await expect(page.getByText("Decided by a person: check by hand")).toBeVisible();
});
