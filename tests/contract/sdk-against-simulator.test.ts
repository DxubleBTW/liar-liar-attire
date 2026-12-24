/**
 * Runs the real clothsy-ai SDK against the local simulator over real HTTP.
 * The SDK always gets the simulator's base URL and fake key, so nothing here can reach the real service.
 */
import {
  Clothsy,
  InsufficientCreditsError,
  RateLimitError,
  TryOnFailedError,
  TryOnTimeoutError,
  ValidationError,
  type ClothsyOptions,
  type CreateTryOnParams,
} from "clothsy-ai";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import type { ClothsyErrorCode } from "@/server/clothsy/contract";
import { SAMPLE_JPEG, SAMPLE_PNG, startClothsySimulator, type ClothsySimulator } from "../support/clothsy-simulator";

const PARAMS: CreateTryOnParams = {
  person: { url: "https://shopper.example.invalid/me.jpg" },
  garment: { url: "https://shop.example.invalid/shirt.jpg" },
  consent: true,
};
const REJECTIONS: ClothsyErrorCode[] = ["PERSON_PHOTO_REJECTED", "IMAGE_REJECTED", "GARMENT_REJECTED"];

let sim: ClothsySimulator;
beforeEach(async () => {
  sim = await startClothsySimulator();
});
afterEach(async () => {
  await sim.close();
});

const client = (options: ClothsyOptions = {}): Clothsy => new Clothsy({ apiKey: sim.apiKey, baseUrl: sim.baseUrl, ...options });

const startRequests = (): number => sim.requests.filter((r) => r.method === "POST" && r.path === "/api/v1/tryons").length;

describe("clothsy-ai SDK against the simulator", () => {
  it("uploads two photos, starts a try-on and waits until it succeeds", async () => {
    const clothsy = client();
    const person = await clothsy.images.upload(SAMPLE_PNG);
    const garment = await clothsy.images.upload(SAMPLE_JPEG);
    expect(person.id.startsWith("img_")).toBe(true);
    const created = await clothsy.tryons.create({
      person: { imageId: person.id },
      garment: { imageId: garment.id },
      title: "Test shirt",
      consent: true,
    });
    expect(created.status).toBe("pending");
    const done = await clothsy.tryons.waitFor(created.id, { intervalMs: 1 });
    expect(done).toMatchObject({ id: created.id, status: "success" });
    const image = await fetch(done.resultUrl);
    expect(new Uint8Array(await image.arrayBuffer())).toEqual(SAMPLE_PNG);
    expect(await clothsy.account.credits()).toBe(99);
  });

  it("throws TryOnFailedError when the try-on fails, and the credit comes back", async () => {
    sim.setScenario({ finishAs: "failed", failureMessage: "Simulator: no person found." });
    const clothsy = client();
    const created = await clothsy.tryons.create(PARAMS);
    expect(sim.credits).toBe(99);
    const waiting = clothsy.tryons.waitFor(created.id, { intervalMs: 1 });
    await expect(waiting).rejects.toBeInstanceOf(TryOnFailedError);
    await expect(waiting).rejects.toMatchObject({ tryOnId: created.id, message: "Simulator: no person found." });
    expect(await clothsy.account.credits()).toBe(100);
  });

  it("throws InsufficientCreditsError when the account has no credits", async () => {
    sim.setScenario({ credits: 0 });
    const starting = client().tryons.create(PARAMS);
    await expect(starting).rejects.toBeInstanceOf(InsufficientCreditsError);
    await expect(starting).rejects.toMatchObject({ status: 402, code: "INSUFFICIENT_CREDITS" });
    expect(sim.tryOnCount).toBe(0);
  });

  it.each(REJECTIONS)("throws ValidationError with code %s when Clothsy rejects a photo", async (code) => {
    sim.setScenario({ nextFailures: [code] });
    const starting = client().tryons.create(PARAMS);
    await expect(starting).rejects.toBeInstanceOf(ValidationError);
    await expect(starting).rejects.toMatchObject({ status: 422, code });
    expect(startRequests()).toBe(1);
    expect(sim.credits).toBe(100);
  });

  it("reports the Retry-After seconds on RateLimitError once starts pass 12 a minute", async () => {
    const clothsy = client();
    for (let i = 0; i < 12; i++) await clothsy.tryons.create(PARAMS);
    sim.advance(15_000);
    const starting = client({ maxRetries: 0 }).tryons.create(PARAMS);
    await expect(starting).rejects.toBeInstanceOf(RateLimitError);
    await expect(starting).rejects.toMatchObject({ status: 429, code: "RATE_LIMITED", retryAfter: 45 });
    expect(startRequests()).toBe(13);
    sim.advance(45_000);
    await expect(client({ maxRetries: 0 }).tryons.create(PARAMS)).resolves.toMatchObject({ status: "pending" });
  });

  it("retries a dropped connection with the same key, so only one try-on starts and one credit is used", async () => {
    sim.setScenario({ dropConnectionOnce: true });
    const clothsy = client();
    const created = await clothsy.tryons.create({ ...PARAMS, idempotencyKey: "order-0001-drop" });
    const starts = sim.requests.filter((r) => r.path === "/api/v1/tryons");
    expect(starts.map((r) => r.idempotencyKey)).toEqual(["order-0001-drop", "order-0001-drop"]);
    expect(sim.tryOnCount).toBe(1);
    expect(sim.credits).toBe(99);
    await expect(clothsy.tryons.waitFor(created.id, { intervalMs: 1 })).resolves.toMatchObject({ status: "success" });
    expect(await clothsy.account.credits()).toBe(99);
  });

  it("throws TryOnTimeoutError when the try-on never finishes", async () => {
    sim.setScenario({ neverFinish: true });
    const clothsy = client();
    const created = await clothsy.tryons.create(PARAMS);
    const waiting = clothsy.tryons.waitFor(created.id, { timeoutMs: 150, intervalMs: 10 });
    await expect(waiting).rejects.toBeInstanceOf(TryOnTimeoutError);
    await expect(waiting).rejects.toMatchObject({ tryOnId: created.id });
  });
});
