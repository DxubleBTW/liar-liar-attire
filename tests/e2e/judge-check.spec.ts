/**
 * A judge opens the private link and watches real try-ons being checked. Runs only against npm run preview:judge, where
 * Clothsy is a pretend one: E2E_JUDGE=yes E2E_URL=http://localhost:3310 npx playwright test judge-check
 */
import { expect, test } from "@playwright/test";
import { AuditReplySchema } from "@/shared/api";
import { CELL_LINK, seriousAxeFindings, sideways, watchProblems } from "./support";

const CODE = "PREVIEW-ONLY-CODE";
test.skip(process.env.E2E_JUDGE !== "yes", "Needs the preview with a pretend Clothsy");

test("the judge link opens a small live check that runs to the end", async ({ page }) => {
  test.setTimeout(150_000);
  const problems = watchProblems(page);
  await page.goto(`/audits/new#code=${CODE}`);
  await expect(page.getByRole("radio", { name: /^Live Clothsy try-ons/ })).toBeChecked();
  await expect(page.getByLabel("Judge code")).toHaveValue(CODE);
  await expect(page.getByRole("group", { name: "Person" }).getByRole("radio")).toHaveCount(5);
  await expect(page.getByText(/^3\s*pictures$/)).toBeVisible();
  // Two products are the most, so the others wait until one is cleared.
  const boxes = page.getByRole("group", { name: "Products" }).getByRole("checkbox");
  await expect(boxes.nth(2)).toBeDisabled();
  expect(await seriousAxeFindings(page)).toEqual([]);
  const { scrollWidth, innerWidth } = await sideways(page);
  expect(scrollWidth).toBeLessThanOrEqual(innerWidth);

  await page.getByRole("button", { name: "Start the check" }).click();
  await page.waitForURL(/\/audits\/judge-[a-f0-9]+$/);
  await expect(page.getByText("Clothsy is making these now", { exact: false })).toBeVisible();
  expect(await seriousAxeFindings(page)).toEqual([]);
  await expect(page.getByRole("link", { name: CELL_LINK })).toHaveCount(2, { timeout: 120_000 });
  await expect(page.getByText("Live Clothsy results")).toBeVisible();
  await expect(page.getByRole("link", { name: "Start another check" })).toBeVisible();

  await page.getByRole("link", { name: CELL_LINK }).first().click();
  await expect(page.getByRole("img", { name: /^AI-generated try-on of the / })).toBeVisible();
  expect(problems).toEqual([]);
});

test("a wrong code is refused in plain words", async ({ page }) => {
  await page.goto("/audits/new");
  await page.getByRole("radio", { name: /^Live Clothsy try-ons/ }).check();
  await page.getByLabel("Judge code").fill("not-the-code-at-all");
  await page.getByRole("button", { name: "Start the check" }).click();
  await expect(page.getByRole("alert").filter({ hasText: "judge code" })).toHaveText("That judge code does not fit. Check it and try again.");
  await expect(page).toHaveURL(/\/audits\/new$/);
});

test("a check goes on after its page is closed, and the time away does not count as Clothsy's", async ({ page, request }) => {
  test.setTimeout(120_000);
  await page.goto(`/audits/new#code=${CODE}`);
  await page.getByRole("radio", { name: "Person B" }).check();
  await page.getByRole("button", { name: "Start the check" }).click();
  await page.waitForURL(/\/audits\/judge-[a-f0-9]+$/);
  const id = new URL(page.url()).pathname.split("/").at(-1)!;
  await page.close();
  // Reading a check never moves it forward.
  const read = async () => AuditReplySchema.parse(await (await request.get(`/api/audits/${id}`)).json()).audit;
  await expect.poll(async () => (await read()).runs.every((r) => r.state.status === "done"), { timeout: 90_000, intervals: [3_000] }).toBe(true);
  for (const run of (await read()).runs) expect(run.state.status === "done" ? run.state.latencyMs : Infinity).toBeLessThan(20_000);
});
