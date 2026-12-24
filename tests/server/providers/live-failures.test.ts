/**
 * The live provider's failures against the local Clothsy simulator through the real SDK.
 * Every failure goes through failureOf(), which also checks the message is safe to show.
 */
import { ClothsyError, ConnectionError, TryOnTimeoutError, type FetchLike } from "clothsy-ai";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import type { Failure } from "@/core/domain";
import { CLOTHSY_ERROR_CODES, CLOTHSY_ERRORS, type ClothsyErrorCode } from "@/server/clothsy/contract";
import { idempotencyKey } from "@/server/contracts";
import { FAILURES, failureFor } from "@/server/providers/live-failures";
import { requestKey } from "@/server/providers/request-key";
import { SIMULATOR_API_KEY, startClothsySimulator, type ClothsySimulator } from "../../support/clothsy-simulator";
import {
  checkUntilDone, expectSafeMessage, failureOf, HOUR, makeHarness, makeRequest, requestsTo, successOf, testFetch, ticketOf,
} from "./live-harness";

let sim: ClothsySimulator;
beforeEach(async () => {
  sim = await startClothsySimulator();
});
afterEach(async () => {
  await sim.close();
});

const KEY = requestKey(makeRequest());

/** Starts one try-on whose create call gets this error code from the simulator. */
async function createFailsWith(code: ClothsyErrorCode): Promise<{ failure: Failure; state: string | undefined }> {
  sim.setScenario({ nextFailures: [code] });
  const { provider, ledger } = makeHarness(sim);
  const failure = failureOf(await provider.start(makeRequest()));
  return { failure, state: (await ledger.find(KEY))?.state };
}

describe("live provider: refusals and outages", () => {
  it("photo refused", async () => {
    const { failure, state } = await createFailsWith("PERSON_PHOTO_REJECTED");
    expect(failure).toMatchObject({ kind: "photo-refused", retryable: false, creditSpent: false });
    expect(state).toBe("refunded");
    expect(sim.credits).toBe(100);
  });

  it("garment refused", async () => {
    const { failure, state } = await createFailsWith("GARMENT_REJECTED");
    expect(failure).toMatchObject({ kind: "garment-refused", retryable: false, creditSpent: false });
    expect(state).toBe("refunded");
  });

  it("rate limit", async () => {
    const { failure, state } = await createFailsWith("RATE_LIMITED");
    expect(failure).toMatchObject({ kind: "rate-limited", retryable: true, creditSpent: false });
    expect(state).toBe("refunded");
  });

  it("no credits", async () => {
    sim.setScenario({ credits: 0 });
    const { provider, ledger } = makeHarness(sim);
    expect(failureOf(await provider.start(makeRequest()))).toMatchObject({ kind: "no-credits", retryable: false, creditSpent: false });
    expect((await ledger.find(KEY))?.state).toBe("refunded");
    expect(sim.tryOnCount).toBe(0);
  });

  it("service down on upload refunds", async () => {
    sim.setScenario({ uploadFailures: ["UNAVAILABLE"] });
    const { provider, ledger } = makeHarness(sim);
    expect(failureOf(await provider.start(makeRequest()))).toMatchObject({ kind: "service-down", retryable: true, creditSpent: false });
    expect((await ledger.find(KEY))?.state).toBe("refunded");
    expect(requestsTo(sim, "/tryons")).toHaveLength(0);
  });

  it("connection drop on create does not refund and reuses the idempotency key", async () => {
    sim.setScenario({ dropConnectionOnce: true });
    const { provider, ledger } = makeHarness(sim);
    const dropped = failureOf(await provider.start(makeRequest()));
    expect(dropped).toMatchObject({ kind: "service-down", retryable: true, creditSpent: true });
    expect(await ledger.find(KEY)).toMatchObject({ state: "reserved", attempt: 1, tryOnId: null });
    expect(sim.credits).toBe(99);

    const ticket = ticketOf(await provider.start(makeRequest()));
    expect(requestsTo(sim, "/tryons").map((r) => r.idempotencyKey)).toEqual([idempotencyKey(KEY, 1), idempotencyKey(KEY, 1)]);
    successOf(await checkUntilDone(provider, ticket));
    expect(sim.tryOnCount).toBe(1);
    expect(sim.credits).toBe(99);
  });

  it("expired result", async () => {
    // The result link expires between the poll that saw success and our download.
    const { provider, ledger } = makeHarness(sim, {
      fetchResult: (url, options, resolve) => {
        sim.advance(25 * HOUR);
        return testFetch(url, options, resolve);
      },
    });
    const ticket = ticketOf(await provider.start(makeRequest()));
    expect(failureOf(await checkUntilDone(provider, ticket))).toMatchObject({ kind: "expired-result", retryable: false, creditSpent: true });
    expect((await ledger.find(KEY))?.state).toBe("reserved");
  });

  it("corrupt image", async () => {
    sim.setScenario({ corruptResult: true });
    const { provider, ledger } = makeHarness(sim);
    const ticket = ticketOf(await provider.start(makeRequest()));
    expect(failureOf(await checkUntilDone(provider, ticket))).toMatchObject({ kind: "bad-image", retryable: false, creditSpent: true });
    expect(await ledger.find(KEY)).toMatchObject({ state: "reserved", result: null });
    expect(sim.credits).toBe(99);
  });

  it("unknown error code", async () => {
    // The simulator only speaks known codes, so this one create answer is replaced on its way back.
    const swapCreate: FetchLike = async (input, init) => {
      const url = typeof input === "string" ? input : input instanceof URL ? input.href : input.url;
      if (init?.method === "POST" && url.endsWith("/tryons")) {
        const body = { error: "Brand new server wording at https://example.invalid", code: "BRAND_NEW_CODE" };
        return new Response(JSON.stringify(body), { status: 400, headers: { "content-type": "application/json" } });
      }
      return globalThis.fetch(input, init);
    };
    const { provider, ledger } = makeHarness(sim, { client: { fetch: swapCreate } });
    expect(failureOf(await provider.start(makeRequest()))).toMatchObject({ kind: "failed", retryable: false, creditSpent: false });
    expect((await ledger.find(KEY))?.state).toBe("refunded");
  });

  it("budget blocked makes zero requests", async () => {
    const { provider } = makeHarness(sim, { budget: 0 });
    expect(failureOf(await provider.start(makeRequest()))).toMatchObject({ kind: "budget-blocked", retryable: false, creditSpent: false });
    expect(sim.requests).toHaveLength(0);
  });
});

const EXPECTED_KIND: Record<ClothsyErrorCode, Failure["kind"]> = {
  MISSING_IDEMPOTENCY_KEY: "failed",
  INVALID_IMAGE_URL: "failed",
  IMAGE_DOWNLOAD_FAILED: "failed",
  UNSUPPORTED_IMAGE: "bad-image",
  INVALID_IMAGE_ID: "failed",
  INVALID_API_KEY: "not-configured",
  INSUFFICIENT_CREDITS: "no-credits",
  CONSENT_REQUIRED: "failed",
  NOT_FOUND: "failed",
  METHOD_NOT_ALLOWED: "failed",
  IMAGE_TOO_LARGE: "bad-image",
  PERSON_PHOTO_REJECTED: "photo-refused",
  IMAGE_REJECTED: "photo-refused",
  GARMENT_REJECTED: "garment-refused",
  RATE_LIMITED: "rate-limited",
  INTERNAL_ERROR: "service-down",
  START_FAILED: "service-down",
  UNAVAILABLE: "service-down",
};

describe("live provider: every Clothsy error code", () => {
  it.each(CLOTHSY_ERROR_CODES)("maps %s from a create call", async (code) => {
    const { failure, state } = await createFailsWith(code);
    expect(failure.kind).toBe(EXPECTED_KIND[code]);
    const server = CLOTHSY_ERRORS[code].status >= 500;
    // A 4xx means nothing started, so the credit comes back. A 5xx might have started, so it is kept.
    expect(failure.creditSpent).toBe(server);
    expect(state).toBe(server ? "reserved" : "refunded");
    if (code === "RATE_LIMITED" || server) expect(failure.retryable).toBe(true);
  });
});

describe("no failure message contains the API key, http or a stack trace", () => {
  const leaky = `key ${SIMULATOR_API_KEY} at https://api.example.invalid/v1\n    at create (client.js:12:3)`;
  const errors: unknown[] = [
    ...CLOTHSY_ERROR_CODES.map((code) => new ClothsyError(leaky, { code, status: CLOTHSY_ERRORS[code].status })),
    new ConnectionError(leaky),
    new TryOnTimeoutError(leaky, "tryon_1"),
    new ClothsyError(leaky, { code: "SOMETHING_ELSE", status: 418 }),
    new Error(leaky),
    leaky,
  ];

  it.each(errors.map((error, i): [number, unknown] => [i, error]))("error %i maps to a safe message", (_i, error) => {
    expectSafeMessage(failureFor(error).message);
  });

  it.each(Object.entries(FAILURES))("fixed message %s is safe", (_name, failure) => {
    expectSafeMessage(failure.message);
  });

  it("maps a TryOnTimeoutError to a retryable timeout", () => {
    expect(failureFor(new TryOnTimeoutError("late", "tryon_1"))).toMatchObject({ kind: "timeout", retryable: true });
  });
});
