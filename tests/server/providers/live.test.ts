/**
 * The live provider against the local Clothsy simulator through the real SDK. Never the real host.
 * These cover paying once: repeats, races, reuse, timeouts and retries.
 */
import type { FetchLike } from "clothsy-ai";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { idempotencyKey } from "@/server/contracts";
import { createClothsyClient } from "@/server/providers/live";
import { requestKey } from "@/server/providers/request-key";
import { createMemoryStore, sha256Hex } from "@/server/store/memory-store";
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
  it("conservatively keeps the credit if an injected client hid its first paid response behind retries", async () => {
    let creates = 0;
    const fetch: FetchLike = async (input, init) => {
      if (!String(input instanceof Request ? input.url : input).endsWith("/tryons")) return globalThis.fetch(input, init);
      if (++creates === 1) {
        const paid = await globalThis.fetch(input, init);
        await paid.text();
        throw new Error("lost reply");
      }
      return Response.json({ error: "busy", code: "RATE_LIMITED" }, { status: 429, headers: { "retry-after": "0" } });
    };
    const { provider, ledger } = makeHarness(sim, { budget: 1, client: { maxRetries: 2, fetch } });
    expect(failureOf(await provider.start(makeRequest()))).toMatchObject({ kind: "rate-limited", creditSpent: true });
    expect(creates).toBe(3);
    expect(sim.credits).toBe(99);
    expect((await ledger.summary()).used).toBe(1);
    expect(failureOf(await provider.start(makeRequest({ repeat: 2 }))).kind).toBe("budget-blocked");
  });

  it("does not let SDK retries hide a charge behind a later 429", async () => {
    const { maxRetries } = createClothsyClient(sim.apiKey);
    sim.setScenario({ dropConnectionOnce: true });
    const { provider, ledger } = makeHarness(sim, { budget: 1, client: { maxRetries } });
    expect(failureOf(await provider.start(makeRequest())).creditSpent).toBe(true);
    expect(requestsTo(sim, "/tryons")).toHaveLength(1);
    expect(sim.credits).toBe(99);
    sim.setScenario({ nextFailures: ["RATE_LIMITED"] });
    expect(failureOf(await provider.start(makeRequest()))).toMatchObject({ kind: "rate-limited", creditSpent: true });
    expect((await ledger.summary()).used).toBe(1);
    expect(failureOf(await provider.start(makeRequest({ repeat: 2 }))).kind).toBe("budget-blocked");
    const ticket = ticketOf(await provider.start(makeRequest()));
    successOf(await checkUntilDone(provider, ticket));
    expect(requestsTo(sim, "/tryons").map((r) => r.idempotencyKey)).toEqual(Array(3).fill(idempotencyKey(KEY, 1)));
    expect(sim.credits).toBe(99);
  });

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

  it("times a try-on that was picked up again from when it was sent again", async () => {
    sim.setScenario({ dropConnectionOnce: true });
    const { provider, ledger, clock } = makeHarness(sim);
    expect(failureOf(await provider.start(makeRequest())).creditSpent).toBe(true);
    clock.at += 48 * 60_000;
    const ticket = ticketOf(await provider.start(makeRequest()));
    clock.at += 17_000;
    expect(successOf(await checkUntilDone(provider, ticket)).latencyMs).toBe(17_000);
    expect(await ledger.find(KEY)).toMatchObject({ attempt: 1, result: { latencyMs: 17_000 } });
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

  it("a ticket whose picture was deleted on purpose is not downloaded again", async () => {
    const { provider, ledger, blobs } = makeHarness(sim);
    const ticket = ticketOf(await provider.start(makeRequest()));
    successOf(await checkUntilDone(provider, ticket));
    await blobs.delete(sha256Hex(SAMPLE_PNG));
    expect(await ledger.discard(sha256Hex(SAMPLE_PNG))).toBe(1);
    const seen = sim.requests.length;
    expect(failureOf(await provider.check(ticket))).toMatchObject({ kind: "failed", retryable: true, creditSpent: true });
    expect(sim.requests.length).toBe(seen);
    expect(await blobs.get(sha256Hex(SAMPLE_PNG))).toBeNull();
  });
});

describe("live provider: two workers on one ledger", () => {
  /** A client whose uploads wait until release() and then fail with a 503, like a worker stuck on a slow network. */
  function stalledUploads() {
    let reached!: () => void;
    let release!: () => void;
    const atUpload = new Promise<void>((resolve) => (reached = resolve));
    const gate = new Promise<void>((resolve) => (release = resolve));
    const fetch: FetchLike = async (input, init) => {
      const url = typeof input === "string" ? input : input instanceof URL ? input.href : input.url;
      if (init?.method === "POST" && url.endsWith("/images")) {
        reached();
        await gate;
        return new Response(JSON.stringify({ error: "Unavailable", code: "UNAVAILABLE" }), { status: 503, headers: { "content-type": "application/json" } });
      }
      return globalThis.fetch(input, init);
    };
    return { fetch, atUpload, release };
  }

  it("a stalled worker whose upload fails continues with the other worker's try-on instead of refunding it", async () => {
    const store = createMemoryStore();
    const stalled = stalledUploads();
    const a = makeHarness(sim, { store, client: { fetch: stalled.fetch } });
    const b = makeHarness(sim, { store });

    const fromA = a.provider.start(makeRequest());
    await stalled.atUpload;
    // B finds A's reservation, sends the same Idempotency-Key and gets job1.
    const job1 = ticketOf(await b.provider.start(makeRequest()));
    stalled.release();

    expect(ticketOf(await fromA)).toBe(job1);
    expect(await a.ledger.find(KEY)).toMatchObject({ state: "reserved", attempt: 1, tryOnId: job1 });
    // A retry, from either worker, resumes job1 instead of buying attempt 2.
    expect(ticketOf(await a.provider.start(makeRequest()))).toBe(job1);
    successOf(await checkUntilDone(b.provider, job1));
    expect(requestsTo(sim, "/tryons").map((r) => r.idempotencyKey)).toEqual([idempotencyKey(KEY, 1)]);
    expect(sim.tryOnCount).toBe(1);
    expect(sim.credits).toBe(99);
  });

  it("never buys twice when one worker gives up while another worker's create is still on its way", async () => {
    const store = createMemoryStore();
    let sent!: () => void;
    let release!: () => void;
    const atCreate = new Promise<void>((r) => { sent = r; });
    const held = new Promise<void>((r) => { release = r; });
    // B's create reaches Clothsy and is charged, but the answer is slow.
    const slowAnswer: typeof globalThis.fetch = async (input, init) => {
      const reply = await globalThis.fetch(input, init);
      if (String(input instanceof Request ? input.url : input).endsWith("/tryons")) { sent(); await held; }
      return reply;
    };
    const stalled = stalledUploads();
    const a = makeHarness(sim, { store, budget: 1, client: { fetch: stalled.fetch } });
    const b = makeHarness(sim, { store, budget: 1, client: { fetch: slowAnswer } });

    const fromA = a.provider.start(makeRequest());
    await stalled.atUpload;
    const fromB = b.provider.start(makeRequest());
    await atCreate;
    stalled.release();
    const failure = failureOf(await fromA);
    // A different key must not be able to spend the same credit while B's reply is on the way.
    const c = makeHarness(sim, { store, budget: 1 });
    const other = await c.provider.start(makeRequest({ repeat: 2 }));
    // Someone tries again before B hears back.
    const job1 = ticketOf(await c.provider.start(makeRequest()));
    release();

    expect(ticketOf(await fromB)).toBe(job1);
    expect(failureOf(other).kind).toBe("budget-blocked");
    expect(failure.creditSpent).toBe(true);
    expect(sim.tryOnCount).toBe(1);
    expect(sim.credits).toBe(99);
    expect((await c.ledger.summary()).used).toBe(1);
  });
});
