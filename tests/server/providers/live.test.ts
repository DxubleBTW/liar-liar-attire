/**
 * The live provider against the local Clothsy simulator through the real SDK. Never the real host.
 * These cover paying once: repeats, races, reuse, timeouts and retries.
 */
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { idempotencyKey } from "@/server/contracts";
import { requestKey } from "@/server/providers/request-key";
import { sha256Hex } from "@/server/store/memory-store";
import { SAMPLE_PNG, startClothsySimulator, type ClothsySimulator } from "../../support/clothsy-simulator";
import { checkUntilDone, failureOf, makeHarness, makeRequest, requestsTo, START, successOf, ticketOf } from "./live-harness";

let sim: ClothsySimulator;
beforeEach(async () => {
  sim = await startClothsySimulator();
});
afterEach(async () => {
  await sim.close();
});

const KEY = requestKey(makeRequest());

describe("live provider: paying once", () => {
  it("happy path keeps the exact result bytes", async () => {
    const { provider, ledger, blobs, clock } = makeHarness(sim);
    const ticket = ticketOf(await provider.start(makeRequest()));
    expect(ticket).toMatch(/^tryon_sim_/);
    clock.at += 4_000;
    const outcome = successOf(await checkUntilDone(provider, ticket));

    expect(outcome.bytes).toEqual(SAMPLE_PNG);
    expect(outcome.mime).toBe("image/png");
    expect(outcome.source).toEqual({ mode: "live", tryOnId: ticket, capturedAt: new Date(START + 4_000).toISOString() });
    expect(outcome.latencyMs).toBe(4_000);
    expect((await blobs.get(sha256Hex(SAMPLE_PNG)))?.bytes).toEqual(SAMPLE_PNG);
    expect(await ledger.find(KEY)).toMatchObject({ state: "spent", attempt: 1, tryOnId: ticket, result: { image: sha256Hex(SAMPLE_PNG), latencyMs: 4_000 } });
    expect(requestsTo(sim, "/images")).toHaveLength(2);
    expect(requestsTo(sim, "/tryons").map((r) => r.idempotencyKey)).toEqual([idempotencyKey(KEY, 1)]);
    expect(sim.requests.some((r) => r.path.endsWith("/tryons/sync"))).toBe(false);
    expect(sim.credits).toBe(99);
  });

  it("duplicate start pays once", async () => {
    const { provider } = makeHarness(sim);
    const first = ticketOf(await provider.start(makeRequest()));
    const seen = sim.requests.length;
    expect(ticketOf(await provider.start(makeRequest()))).toBe(first);
    expect(sim.requests.length).toBe(seen);
    successOf(await checkUntilDone(provider, first));
    expect(sim.tryOnCount).toBe(1);
    expect(sim.credits).toBe(99);
  });

  it("two starts at the same moment pay once", async () => {
    const { provider } = makeHarness(sim);
    const [a, b] = await Promise.all([provider.start(makeRequest()), provider.start(makeRequest())]);
    expect(ticketOf(a)).toBe(ticketOf(b));
    expect(requestsTo(sim, "/tryons")).toHaveLength(1);
    expect(requestsTo(sim, "/images")).toHaveLength(2);
    expect(sim.tryOnCount).toBe(1);
  });

  it("a finished pair is reused with no network, whoever asks", async () => {
    const { provider, clock } = makeHarness(sim);
    const ticket = ticketOf(await provider.start(makeRequest()));
    clock.at += 2_500;
    const first = successOf(await checkUntilDone(provider, ticket));
    const seen = sim.requests.length;
    clock.at += 60_000;

    // Same photos, title and repeat: a different person id, garment id or purpose still reuses it.
    const again = successOf(await provider.start(makeRequest({ personId: "m2", garment: { kind: "product", id: "x" }, purpose: "calibration" })));
    expect(again.bytes).toEqual(SAMPLE_PNG);
    expect(again.source).toEqual(first.source);
    expect(again.latencyMs).toBe(first.latencyMs);
    expect(successOf(await provider.check(ticket)).bytes).toEqual(SAMPLE_PNG);
    expect(sim.requests.length).toBe(seen);
    expect(sim.credits).toBe(99);
  });

  it("timeout then a later check still collects the result without paying again", async () => {
    const { provider, ledger, clock } = makeHarness(sim);
    const ticket = ticketOf(await provider.start(makeRequest()));
    clock.at += 6 * 60_000;
    const timeout = failureOf(await provider.check(ticket));
    expect(timeout).toMatchObject({ kind: "timeout", retryable: true, creditSpent: true });
    expect(await ledger.find(KEY)).toMatchObject({ state: "reserved", tryOnId: ticket });

    expect(ticketOf(await provider.start(makeRequest()))).toBe(ticket);
    const outcome = successOf(await provider.check(ticket));
    expect(outcome.bytes).toEqual(SAMPLE_PNG);
    expect(outcome.latencyMs).toBe(6 * 60_000);
    expect(requestsTo(sim, "/tryons")).toHaveLength(1);
    expect(sim.credits).toBe(99);
  });

  it("a failed try-on that is retried uses attempt 2 and a new idempotency key", async () => {
    sim.setScenario({ finishAs: "failed" });
    const { provider, ledger, clock } = makeHarness(sim);
    const first = ticketOf(await provider.start(makeRequest()));
    const failure = failureOf(await checkUntilDone(provider, first));
    expect(failure).toEqual({ kind: "failed", message: expect.any(String), retryable: true, creditSpent: false });
    expect(await ledger.find(KEY)).toMatchObject({ state: "refunded", attempt: 1 });
    expect(sim.credits).toBe(100);

    sim.setScenario({ finishAs: "success" });
    clock.at += 10_000;
    const second = ticketOf(await provider.start(makeRequest()));
    expect(second).not.toBe(first);
    clock.at += 3_000;
    const outcome = successOf(await checkUntilDone(provider, second));
    // Timed from attachTryOn of attempt 2, not from the first attempt's createdAt.
    expect(outcome.latencyMs).toBe(3_000);
    expect(await ledger.find(KEY)).toMatchObject({ state: "spent", attempt: 2, tryOnId: second });
    expect(requestsTo(sim, "/tryons").map((r) => r.idempotencyKey)).toEqual([idempotencyKey(KEY, 1), idempotencyKey(KEY, 2)]);
    expect(sim.credits).toBe(99);
  });

  it("checking a ticket that is not in the ledger makes no request", async () => {
    const { provider } = makeHarness(sim);
    expect(failureOf(await provider.check("tryon_not_ours"))).toMatchObject({ kind: "failed", creditSpent: false });
    expect(sim.requests).toHaveLength(0);
  });
});
