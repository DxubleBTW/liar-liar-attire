/** Visitors who ask for less motion get a still page that still tells the whole story. */
import { expect, test } from "@playwright/test";

test.use({ contextOptions: { reducedMotion: "reduce" } });

test("with reduced motion, / has no lasting animation and every scene keeps its words", async ({ page }) => {
  await page.goto("/");
  await page.waitForLoadState("networkidle");

  const moving = await page.evaluate(() =>
    document.getAnimations()
      .filter((a) => a.playState === "running")
      .map((a) => {
        const duration = a.effect?.getComputedTiming().duration;
        const what = a instanceof CSSAnimation ? `animation ${a.animationName}` : a instanceof CSSTransition ? `transition ${a.transitionProperty}` : `script animation ${a.id}`;
        const target = a.effect instanceof KeyframeEffect && a.effect.target ? a.effect.target.tagName.toLowerCase() : "?";
        return { what: `${what} on ${target}`, ms: typeof duration === "number" ? duration : 0 };
      })
      // 0.01 s: what the reduced-motion rule leaves on transitions.
      .filter((a) => a.ms > 10),
  );
  expect(moving, moving.map((m) => `${m.what}: ${m.ms} ms`).join("\n")).toEqual([]);

  // Nothing plays, so nothing may be missing: every scene is one press away and says the same words.
  await expect(page.getByRole("heading", { level: 1, name: "Catch AI try-on fibs" })).toBeVisible();
  await expect(page.getByRole("link", { name: "See a finished check", exact: true })).toBeVisible();
  const scenes = page.getByRole("navigation", { name: "Scenes" }).getByRole("link");
  // A phone shows the row of scenes from the second one on.
  await page.keyboard.press("PageDown");
  await scenes.nth(4).click();
  await expect(page.getByRole("heading", { name: "Same shirt? Not quite" })).toBeVisible();
  await page.getByRole("tab", { name: "Stripes" }).click();
  await expect(page.getByText(/^Count the navy stripes\. The shop’s shirt has 11\./)).toBeVisible();
  await scenes.nth(8).click();
  await expect(page.getByRole("heading", { name: "Now check your shop" })).toBeVisible();
});

for (const path of ["/shop", "/shirt", "/method", "/audits/sample-update"]) {
  test(`with reduced motion, nothing on ${path} keeps moving`, async ({ page }) => {
    await page.goto(path);
    await page.waitForLoadState("networkidle");
    expect(await page.evaluate(() => document.getAnimations().filter((a) => a.playState === "running" && Number(a.effect?.getComputedTiming().duration) > 10).length)).toBe(0);
    await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
  });
}
