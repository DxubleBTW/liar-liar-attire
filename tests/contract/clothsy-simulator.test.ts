/**
 * Checks that the simulator follows every rule of the Clothsy wire format, over real HTTP.
 * Every response body is parsed with the schemas from contract.ts.
 */
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import {
  AccountBodySchema,
  CLOTHSY_ERROR_CODES,
  CLOTHSY_ERRORS,
  CreatedTryOnSchema,
  ErrorBodySchema,
  ReplayedTryOnSchema,
  TryOnStatusBodySchema,
  UploadResponseSchema,
  type ClothsyErrorCode,
  type TryOnStatusBody,
} from "@/server/clothsy/contract";
import {
  SAMPLE_JPEG,
  SAMPLE_PNG,
  SIMULATOR_API_KEY,
  SIMULATOR_HEADER,
  startClothsySimulator,
  type ClothsySimulator,
} from "../support/clothsy-simulator";

const HOUR = 3_600_000;
const MB4 = 4 * 1024 * 1024;
const URLS = {
  personImageUrl: "https://shopper.example.invalid/me.jpg",
  garmentImageUrl: "https://shop.example.invalid/shirt.jpg",
  consent: true,
};

let sim: ClothsySimulator;
beforeEach(async () => {
  sim = await startClothsySimulator();
});
afterEach(async () => {
  await sim.close();
});

interface Reply {
  status: number;
  headers: Headers;
  body: unknown;
}
interface CallOptions {
  /** Bearer key to send. Defaults to the simulator's key; null sends no Authorization header. */
  key?: string | null;
  idempotencyKey?: string;
  json?: unknown;
  form?: FormData;
}

/** `target` is a path under the base URL, or a full URL. */
async function call(method: string, target: string, options: CallOptions = {}): Promise<Reply> {
  const headers: Record<string, string> = {};
  const key = options.key === undefined ? sim.apiKey : options.key;
  if (key !== null) headers.Authorization = `Bearer ${key}`;
  if (options.idempotencyKey !== undefined) headers["Idempotency-Key"] = options.idempotencyKey;
  let body: BodyInit | null = options.form ?? null;
  if (options.json !== undefined) {
    headers["Content-Type"] = "application/json";
    body = JSON.stringify(options.json);
  }
  const url = target.startsWith("http") ? target : `${sim.baseUrl}${target}`;
  const res = await fetch(url, { method, headers, body });
  const text = await res.text();
  const parsed: unknown = text === "" ? null : JSON.parse(text);
  return { status: res.status, headers: res.headers, body: parsed };
}

let keyCounter = 0;
const freshKey = (): string => `sim-test-key-${++keyCounter}`;

const startTryOn = (body: unknown = URLS, idempotencyKey = freshKey(), path = "/tryons"): Promise<Reply> =>
  call("POST", path, { json: body, idempotencyKey });

async function startPending(): Promise<string> {
  const reply = await startTryOn();
  expect(reply.status).toBe(202);
  return CreatedTryOnSchema.parse(reply.body).id;
}

async function poll(id: string): Promise<TryOnStatusBody> {
  const reply = await call("GET", `/tryons/${id}`);
  expect(reply.status).toBe(200);
  return TryOnStatusBodySchema.parse(reply.body);
}

function upload(bytes: Uint8Array<ArrayBuffer>, type = "", field = "file"): Promise<Reply> {
  const form = new FormData();
  form.append(field, new Blob([bytes], { type }), "photo");
  return call("POST", "/images", { form });
}

function expectError(reply: Reply, status: number, code: ClothsyErrorCode): void {
  expect(reply.status).toBe(status);
  expect(CLOTHSY_ERRORS[code].status).toBe(status);
  expect(ErrorBodySchema.parse(reply.body).code).toBe(code);
}

function resultUrlOf(body: TryOnStatusBody): string {
  if (body.resultUrl === null) throw new Error(`Try-on ${body.id} has no result URL`);
  return body.resultUrl;
}

const origin = (): string => new URL(sim.baseUrl).origin;

describe("Clothsy simulator", () => {
  it("listens only on 127.0.0.1 with a fake key and labels every response as the simulator", async () => {
    expect(new URL(sim.baseUrl).hostname).toBe("127.0.0.1");
    expect(sim.baseUrl.endsWith("/api/v1")).toBe(true);
    expect(sim.apiKey).toBe(SIMULATOR_API_KEY);
    expect(sim.apiKey.startsWith("clothsy_live_")).toBe(false);
    const ok = await call("GET", "/account");
    const missing = await call("GET", `${origin()}/elsewhere`);
    expect(ok.headers.get(SIMULATOR_HEADER)).toBe("true");
    expect(missing.headers.get(SIMULATOR_HEADER)).toBe("true");
    expect(AccountBodySchema.parse(ok.body)).toEqual({ credits: 100 });
  });

  it("records each request with its method, path, Idempotency-Key and simulator time", async () => {
    await call("GET", "/account");
    sim.advance(5_000);
    await startTryOn(URLS, "record-me-123");
    const [first, second] = sim.requests;
    expect(second).toEqual({ method: "POST", path: "/api/v1/tryons", idempotencyKey: "record-me-123", at: (first?.at ?? 0) + 5_000 });
    expect(first).toMatchObject({ method: "GET", path: "/api/v1/account", idempotencyKey: null });
  });

  it("rejects every API call without the simulator's bearer key with 401 INVALID_API_KEY", async () => {
    const calls = [
      { method: "POST", path: "/images" },
      { method: "POST", path: "/tryons" },
      { method: "POST", path: "/tryons/sync" },
      { method: "GET", path: "/tryons/x" },
      { method: "GET", path: "/account" },
      { method: "GET", path: "/nope" },
    ];
    for (const { method, path } of calls) {
      for (const key of [null, "clothsy_live_not_ours", `${SIMULATOR_API_KEY}x`, ""]) {
        const json = method === "POST" ? URLS : undefined;
        expectError(await call(method, path, { key, idempotencyKey: freshKey(), json }), 401, "INVALID_API_KEY");
      }
    }
    expect(sim.tryOnCount).toBe(0);
    expect(sim.credits).toBe(100);
  });

  it("accepts JPEG and PNG uploads by their bytes and returns img_ ids that expire in 24 hours", async () => {
    const uploads = [
      { bytes: SAMPLE_PNG, type: "" },
      { bytes: SAMPLE_JPEG, type: "" },
      { bytes: SAMPLE_PNG, type: "image/jpeg" },
    ];
    for (const { bytes, type } of uploads) {
      const reply = await upload(bytes, type);
      expect(reply.status).toBe(200);
      const body = UploadResponseSchema.parse(reply.body);
      expect(Date.parse(body.expiresAt) - (sim.requests.at(-1)?.at ?? 0)).toBe(24 * HOUR);
    }
  });

  it("rejects uploads over 4 MB with 413 and files that are not JPEG or PNG with 400", async () => {
    const tooBig = new Uint8Array(MB4 + 1);
    tooBig.set(SAMPLE_PNG);
    expectError(await upload(tooBig), 413, "IMAGE_TOO_LARGE");
    const justFits = new Uint8Array(MB4);
    justFits.set(SAMPLE_PNG);
    expect((await upload(justFits)).status).toBe(200);
    expectError(await upload(new TextEncoder().encode("GIF89a not allowed"), "image/png"), 400, "UNSUPPORTED_IMAGE");
    expectError(await upload(SAMPLE_PNG, "image/png", "photo"), 400, "UNSUPPORTED_IMAGE");
  });

  it("returns injected upload failures in order before accepting uploads again", async () => {
    sim.setScenario({ uploadFailures: ["IMAGE_REJECTED", "UNAVAILABLE"] });
    expectError(await upload(SAMPLE_PNG), 422, "IMAGE_REJECTED");
    expectError(await upload(SAMPLE_PNG), 503, "UNAVAILABLE");
    expect((await upload(SAMPLE_PNG)).status).toBe(200);
  });

  it("refuses to start a try-on whose Idempotency-Key is missing or malformed", async () => {
    expectError(await call("POST", "/tryons", { json: URLS }), 400, "MISSING_IDEMPOTENCY_KEY");
    for (const key of ["short", "has space key", "bad!chars#here", "x".repeat(129)]) {
      expectError(await startTryOn(URLS, key), 400, "MISSING_IDEMPOTENCY_KEY");
    }
    expect((await startTryOn(URLS, "x".repeat(8))).status).toBe(202);
    expect((await startTryOn(URLS, "Az09_-".repeat(21).slice(0, 128))).status).toBe(202);
    expect(sim.credits).toBe(98);
  });

  it("returns the same try-on for a repeated Idempotency-Key and never charges again, even with a different body", async () => {
    const key = "order-1234-abcd";
    const first = CreatedTryOnSchema.parse((await startTryOn(URLS, key)).body);
    const changed = { ...URLS, garmentImageUrl: "https://other.example.invalid/coat.jpg", title: "Another garment" };
    const pending = await startTryOn(changed, key);
    expect(pending.status).toBe(202);
    expect(ReplayedTryOnSchema.parse(pending.body)).toMatchObject({ id: first.id, status: "pending", resultUrl: null });
    await poll(first.id);
    await poll(first.id);
    for (const path of ["/tryons", "/tryons/sync"]) {
      const done = await startTryOn(changed, key, path);
      expect(done.status).toBe(200);
      expect(ReplayedTryOnSchema.parse(done.body)).toMatchObject({ id: first.id, status: "success" });
    }
    expect(sim.tryOnCount).toBe(1);
    expect(sim.credits).toBe(99);
  });

  it("takes one credit when a try-on starts, gives it back when it fails, and answers 402 at zero", async () => {
    sim.setScenario({ credits: 1, finishAs: "failed" });
    const failing = await startPending();
    expect(AccountBodySchema.parse((await call("GET", "/account")).body).credits).toBe(0);
    expectError(await startTryOn(), 402, "INSUFFICIENT_CREDITS");
    expect(sim.tryOnCount).toBe(1);
    await poll(failing);
    expect((await poll(failing)).status).toBe("failed");
    expect(sim.credits).toBe(1);
    sim.setScenario({ finishAs: "success" });
    const succeeding = await startPending();
    await poll(succeeding);
    expect((await poll(succeeding)).status).toBe("success");
    expect(AccountBodySchema.parse((await call("GET", "/account")).body).credits).toBe(0);
  });

  it("reports a failed try-on as HTTP 200 with status failed, no result URL and a message", async () => {
    sim.setScenario({ finishAs: "failed", failureMessage: "Simulator: no person found.", pollsUntilDone: 1 });
    const id = await startPending();
    const expected = { id, status: "failed", resultUrl: null, message: "Simulator: no person found." };
    expect(await poll(id)).toEqual(expected);
    expect(await poll(id)).toEqual(expected);
    expectError(await call("GET", `${origin()}/results/${id}.png`, { key: null }), 404, "NOT_FOUND");
  });

  it("finishes after the configured number of polls and serves the result image without a key", async () => {
    sim.setScenario({ pollsUntilDone: 3 });
    const person = UploadResponseSchema.parse((await upload(SAMPLE_PNG)).body);
    const garment = UploadResponseSchema.parse((await upload(SAMPLE_JPEG)).body);
    const body = { personImageId: person.id, garmentImageId: garment.id, title: "Test shirt", consent: true };
    const created = CreatedTryOnSchema.parse((await startTryOn(body)).body);
    expect(created.pollUrl).toBe(`/api/v1/tryons/${created.id}`);
    expect((await poll(created.id)).status).toBe("pending");
    expect((await poll(created.id)).status).toBe("pending");
    const url = resultUrlOf(await poll(created.id));
    expect(url).toBe(`${origin()}/results/${created.id}.png`);
    const image = await fetch(url);
    expect(image.status).toBe(200);
    expect(image.headers.get("content-type")).toBe("image/png");
    expect(new Uint8Array(await image.arrayBuffer())).toEqual(SAMPLE_PNG);

    sim.setScenario({ pollsUntilDone: 1, resultImage: { bytes: SAMPLE_JPEG, mime: "image/jpeg" } });
    const jpegUrl = resultUrlOf(await poll(await startPending()));
    expect(jpegUrl.endsWith(".jpg")).toBe(true);
    expect((await fetch(jpegUrl)).headers.get("content-type")).toBe("image/jpeg");
  });

  it("stops serving a result 24 simulated hours after the try-on finished", async () => {
    sim.setScenario({ pollsUntilDone: 1 });
    const id = await startPending();
    const url = resultUrlOf(await poll(id));
    sim.advance(24 * HOUR - 1);
    expect((await fetch(url)).status).toBe(200);
    sim.advance(1);
    expectError(await call("GET", url, { key: null }), 404, "NOT_FOUND");
  });

  it("allows 12 starts a minute, then answers 429 with Retry-After in whole seconds", async () => {
    for (let i = 0; i < 12; i++) expect((await startTryOn()).status).toBe(202);
    const blocked = await startTryOn();
    expectError(blocked, 429, "RATE_LIMITED");
    expect(blocked.headers.get("retry-after")).toBe("60");
    sim.advance(30_500);
    expect((await startTryOn()).headers.get("retry-after")).toBe("30");
    sim.advance(29_500);
    expect((await startTryOn()).status).toBe(202);
    expect(sim.credits).toBe(100 - 13);
  });

  it("allows 30 uploads a minute, then answers 429 with Retry-After in whole seconds", async () => {
    for (let i = 0; i < 30; i++) expect((await upload(SAMPLE_PNG)).status).toBe(200);
    const blocked = await upload(SAMPLE_PNG);
    expectError(blocked, 429, "RATE_LIMITED");
    expect(blocked.headers.get("retry-after")).toMatch(/^[1-9]\d*$/);
    sim.advance(60_000);
    expect((await upload(SAMPLE_PNG)).status).toBe(200);
  });

  it("allows 60 polls a minute, then answers 429 with Retry-After in whole seconds", async () => {
    sim.setScenario({ neverFinish: true });
    const id = await startPending();
    for (let i = 0; i < 60; i++) expect((await poll(id)).status).toBe("pending");
    const blocked = await call("GET", `/tryons/${id}`);
    expectError(blocked, 429, "RATE_LIMITED");
    expect(blocked.headers.get("retry-after")).toMatch(/^[1-9]\d*$/);
    sim.advance(60_000);
    expect((await poll(id)).status).toBe("pending");
  });

  it("rejects image ids 24 simulated hours after upload, and unknown ids, with 400 INVALID_IMAGE_ID", async () => {
    const image = UploadResponseSchema.parse((await upload(SAMPLE_PNG)).body);
    const withImage = { personImageId: image.id, garmentImageUrl: URLS.garmentImageUrl, consent: true };
    sim.advance(24 * HOUR - 1);
    expect((await startTryOn(withImage)).status).toBe(202);
    sim.advance(1);
    expectError(await startTryOn(withImage), 400, "INVALID_IMAGE_ID");
    expectError(await startTryOn({ ...withImage, personImageId: "img_sim_unknown" }), 400, "INVALID_IMAGE_ID");
    expect(sim.credits).toBe(99);
  });

  it("answers unknown paths with 404 and wrong methods with 405, always with an error body", async () => {
    expectError(await call("GET", "/tryons/tryon_sim_404"), 404, "NOT_FOUND");
    expectError(await call("GET", "/nothing-here"), 404, "NOT_FOUND");
    expectError(await call("GET", `${origin()}/api/v2/account`), 404, "NOT_FOUND");
    expectError(await call("GET", `${origin()}/`), 404, "NOT_FOUND");
    const wrong = [
      { method: "GET", path: "/images" },
      { method: "GET", path: "/tryons" },
      { method: "GET", path: "/tryons/sync" },
      { method: "POST", path: "/account" },
      { method: "DELETE", path: "/tryons/x" },
      { method: "PUT", path: "/images" },
    ];
    for (const { method, path } of wrong) expectError(await call(method, path), 405, "METHOD_NOT_ALLOWED");
    expectError(await call("POST", `${origin()}/results/x.png`, { key: null }), 405, "METHOD_NOT_ALLOWED");
  });

  it("requires consent and exactly one https URL or image id for each photo", async () => {
    expectError(await startTryOn({ ...URLS, consent: false }), 403, "CONSENT_REQUIRED");
    expectError(await startTryOn({ personImageUrl: URLS.personImageUrl, garmentImageUrl: URLS.garmentImageUrl }), 403, "CONSENT_REQUIRED");
    expectError(await startTryOn({ ...URLS, personImageId: "img_sim_1" }), 400, "INVALID_IMAGE_URL");
    expectError(await startTryOn({ garmentImageUrl: URLS.garmentImageUrl, consent: true }), 400, "INVALID_IMAGE_URL");
    expectError(await startTryOn({ ...URLS, personImageUrl: "http://shopper.example.invalid/me.jpg" }), 400, "INVALID_IMAGE_URL");
    expectError(await startTryOn({ ...URLS, title: "x".repeat(121) }), 400, "INVALID_IMAGE_URL");
    expect((await startTryOn({ ...URLS, title: "x".repeat(120) })).status).toBe(202);
    expect(sim.credits).toBe(99);
  });

  it("returns injected start failures in order with the status from the error table", async () => {
    sim.setScenario({ nextFailures: ["PERSON_PHOTO_REJECTED", "START_FAILED", "RATE_LIMITED"] });
    expectError(await startTryOn(), 422, "PERSON_PHOTO_REJECTED");
    expectError(await startTryOn(), 502, "START_FAILED");
    const limited = await startTryOn();
    expectError(limited, 429, "RATE_LIMITED");
    expect(limited.headers.get("retry-after")).toBe("1");
    expect((await startTryOn()).status).toBe(202);
    expect(sim.credits).toBe(99);
  });

  it("finishes at once on the sync endpoint unless the try-on never finishes", async () => {
    const done = await startTryOn(URLS, freshKey(), "/tryons/sync");
    expect(done.status).toBe(200);
    expect(ReplayedTryOnSchema.parse(done.body).status).toBe("success");
    sim.setScenario({ neverFinish: true });
    const waiting = await startTryOn(URLS, freshKey(), "/tryons/sync");
    expect(waiting.status).toBe(202);
    expect(ReplayedTryOnSchema.parse(waiting.body)).toMatchObject({ status: "pending", resultUrl: null });
    sim.setScenario({ neverFinish: false, finishAs: "failed" });
    const failed = await startTryOn(URLS, freshKey(), "/tryons/sync");
    expect(failed.status).toBe(200);
    expect(ReplayedTryOnSchema.parse(failed.body)).toMatchObject({ status: "failed", resultUrl: null });
    expect(sim.credits).toBe(98);
  });

  it("serves bytes that are not an image when the result is set to be corrupt", async () => {
    sim.setScenario({ corruptResult: true, pollsUntilDone: 1 });
    const image = await fetch(resultUrlOf(await poll(await startPending())));
    expect(image.status).toBe(200);
    expect(image.headers.get("content-type")).toBe("image/png");
    expect(Array.from(new Uint8Array(await image.arrayBuffer()).slice(0, 4))).not.toEqual(Array.from(SAMPLE_PNG.slice(0, 4)));
  });

  it("drops the connection once after recording the try-on, and a retry with the same key gets that try-on", async () => {
    sim.setScenario({ dropConnectionOnce: true });
    await expect(startTryOn(URLS, "drop-key-1234")).rejects.toThrow();
    expect(sim.tryOnCount).toBe(1);
    expect(sim.credits).toBe(99);
    const retry = await startTryOn(URLS, "drop-key-1234");
    expect(retry.status).toBe(202);
    expect(ReplayedTryOnSchema.parse(retry.body).status).toBe("pending");
    expect((await startTryOn()).status).toBe(202);
    expect(sim.tryOnCount).toBe(2);
  });

  it("marks only 429, 500, 502 and 503 errors as retryable", () => {
    for (const code of CLOTHSY_ERROR_CODES) {
      const { status, retryable } = CLOTHSY_ERRORS[code];
      expect(retryable).toBe([429, 500, 502, 503].includes(status));
    }
  });
});
