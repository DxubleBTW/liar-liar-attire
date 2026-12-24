/** Visitors who ask for less motion get a still page that still tells the whole story. */
import { expect, test } from "@playwright/test";

test.use({ contextOptions: { reducedMotion: "reduce" } });

test("with reduced motion, / has no lasting animation and the hero keeps all its information", async ({ page }) => {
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

  const hero = page.locator("main section").first();
  await expect(hero.getByRole("heading", { level: 1, name: /Catch AI try-on fibs before your customers/ })).toBeVisible();
  await expect(hero.getByText(/Liar Liar Attire shows online clothing shops where AI try-on changes a garment/)).toBeVisible();
  await expect(hero.getByRole("link", { name: "Open the sample check", exact: true })).toBeVisible();
  await expect(hero.getByRole("link", { name: "See it in a shop", exact: true })).toBeVisible();
  await expect(hero.getByText(/No account and no key needed\./)).toBeVisible();
  await expect(hero.getByRole("img", { name: /^Simulated try-on of the numbered test shirt/ })).toBeVisible();
  await expect(hero.getByText("Simulated try-on", { exact: true })).toBeVisible();
  await expect(hero.getByRole("slider", { name: "Drag the tape across the shirt" })).toBeVisible();
  // The sweep jumps straight to its end, so the result is there at once, fibs included.
  await expect(hero.getByText(/^\d+ of \d+ squares checked\.$/)).toBeVisible();
  await expect(hero.getByText(/(is|are) gone\.|moved\./).first()).toBeVisible();
  await expect(hero.getByText(/^\d+ (gone|moved|repainted)$/).first()).toBeVisible();
});
