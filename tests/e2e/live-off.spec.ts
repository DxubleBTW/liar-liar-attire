/** With no Clothsy key the app says so plainly and shows the real try-ons we saved. It never talks to Clothsy. */
import { expect, test, type APIRequestContext, type APIResponse } from "@playwright/test";
import { field, only, textField } from "./support";

// A 1x1 PNG. Live try-ons are off, so it never leaves this machine.
const TINY_PNG = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==", "base64");

/** Refuses to send anything when the server says live try-ons are on, so a stray key can never cost a credit. */
async function postLiveWhileOff(request: APIRequestContext): Promise<APIResponse> {
  const status: unknown = await (await request.get("/api/live")).json();
  expect(field(status, "available"), "the test server must have live try-ons off").toBe(false);
  return request.post("/api/live", {
    multipart: { productId: "harbor-stripe-tee", adult: "yes", consent: "yes", photo: { name: "me.png", mimeType: "image/png", buffer: TINY_PNG } },
  });
}

test("/try says live try-ons are off and offers real ones we saved", async ({ page }) => {
  const status: unknown = await (await page.request.get("/api/live")).json();
  expect(field(status, "available")).toBe(false);

  await page.goto("/try");
  await expect(page.getByText(textField(status, "reason"), { exact: false })).toBeVisible();
  await expect(page.getByRole("button", { name: "Make one try-on" })).toHaveCount(0);

  // Six real try-ons, each with its verdict.
  const saved = page.getByRole("main").getByRole("link", { name: / on Person [A-E].*(Safe to show|Show with a warning|Check by hand)/ });
  await expect(saved).toHaveCount(6);
  await saved.first().click();
  await expect(page).toHaveURL(/\/audits\/clothsy-real\/[^/]+\/[^/]+$/);
  await expect(page.getByRole("img", { name: /^AI-generated try-on of the / })).toBeVisible();
});

test("POST /api/live answers with an error status and a plain message", async ({ request }) => {
  only("desktop");
  const response = await postLiveWhileOff(request);
  expect(response.ok()).toBe(false);
  const error = field(await response.json(), "error");
  expect(textField(error, "code")).toBe("live-off");
  const message = textField(error, "message");
  // Plain: one or more whole sentences for a person, no stack trace or code words.
  expect(message).toMatch(/^[A-Z][^\n]*\.$/);
  expect(message).not.toMatch(/Error:|\bat \S+ \(|undefined|null|stack/i);
});

test("POST /api/live answers 503 on purpose while live try-ons are off, never a crash", async ({ request }) => {
  only("desktop");
  const response = await postLiveWhileOff(request);
  expect(response.status()).toBe(503);
  expect(textField(field(await response.json(), "error"), "code")).toBe("live-off");
});
