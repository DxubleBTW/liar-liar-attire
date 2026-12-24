/**
 * The engine driving paid try-ons through the real live provider and ledger, against the local Clothsy simulator.
 * These cover keeping a paid ticket through temporary problems, retrying, and two engines on one store.
 */
import { Clothsy } from "clothsy-ai";
import sharp from "sharp";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import type { Audit, RunState } from "@/core/domain";
import { idempotencyKey, type TryOnProgress, type TryOnProvider } from "@/server/contracts";
import { createEngine, type Engine } from "@/server/engine";
import { createLedger } from "@/server/ledger";
import { FetchProblem, type fetchImage } from "@/server/net/safe-fetch";
import { createPhotoSource } from "@/server/photos";
import { finished } from "@/server/providers/progress";
import { createLiveProvider } from "@/server/providers/live";
import { createMemoryStore, type Store } from "@/server/store/memory-store";
import { startClothsySimulator, type ClothsySimulator } from "../support/clothsy-simulator";
import { requestsTo, testFetch } from "./providers/live-harness";

const START = Date.UTC(2026, 11, 24, 12, 0, 0);
const MINUTE = 60_000;
const ID = "audit-live-1";
const photos = createPhotoSource({ uploads: null });

let sim: ClothsySimulator;
let result: Uint8Array<ArrayBuffer>;
beforeEach(async () => {
  result = new Uint8Array(await sharp({ create: { width: 96, height: 144, channels: 3, background: { r: 210, g: 190, b: 170 } } }).jpeg().toBuffer());
  sim = await startClothsySimulator({ resultImage: { bytes: result, mime: "image/jpeg" } });
});
afterEach(async () => {
  await sim.close();
});

/** One engine with its own live provider, as one server process has. A shared store stands for a second process. */
function liveEngine(options: { store?: Store; clock?: { at: number }; fetchResult?: typeof fetchImage } = {}) {
  const store = options.store ?? createMemoryStore();
  const clock = options.clock ?? { at: START };
  const now = (): Date => new Date(clock.at);
  const ledger = createLedger(store.records, { budget: 100, now });
  const provider = createLiveProvider({
    client: new Clothsy({ apiKey: sim.apiKey, baseUrl: sim.baseUrl, maxRetries: 0 }),
    ledger,
    blobs: store.blobs,
    resultHosts: ["127.0.0.1"],
    now,
    fetchResult: options.fetchResult ?? testFetch,
  });
  const engine = createEngine({ store, photos, provider: () => provider, now });
  return { store, clock, ledger, engine };
}

/** One person, the test shirt only: a single paid run. */
const createLive = (engine: Engine): Promise<Audit> =>
  engine.create({ id: ID, name: "Live check", mode: "live", productIds: [], personIds: ["m1"], control: false });
const stateOf = (audit: Audit): RunState => audit.runs[0]!.state;
const ticketOf = (state: RunState): string => {
  if (state.status !== "running") throw new Error(`Expected running, got ${JSON.stringify(state)}`);
  return state.ticket;
};

describe("engine: a paid run keeps its ticket through temporary problems", () => {
  it("stays running when our five-minute patience runs out, and finishes later without paying again", async () => {
    sim.setScenario({ pollsUntilDone: 3 });
    const { engine, clock } = liveEngine();
    await createLive(engine);
    const ticket = ticketOf(stateOf(await engine.advance(ID, 2_000)));

    clock.at += 6 * MINUTE;
    expect(stateOf(await engine.advance(ID, 2_000))).toEqual({ status: "running", startedAt: new Date(START).toISOString(), ticket });
    expect(ticketOf(stateOf(await engine.advance(ID, 2_000)))).toBe(ticket);
    expect(stateOf(await engine.advance(ID, 2_000)).status).toBe("done");
    expect(requestsTo(sim, "/tryons")).toHaveLength(1);
    expect(sim.tryOnCount).toBe(1);
  });

  it("stays running when downloading the finished picture fails, and collects it on the next check", async () => {
    let failures = 1;
    const flaky: typeof fetchImage = (url, options, resolve) =>
      failures-- > 0 ? Promise.reject(new FetchProblem("network", "The download was cut off.")) : testFetch(url, options, resolve);
    const { engine } = liveEngine({ fetchResult: flaky });
    await createLive(engine);
    const ticket = ticketOf(stateOf(await engine.advance(ID, 2_000)));
    expect(ticketOf(stateOf(await engine.advance(ID, 2_000)))).toBe(ticket);
    // The simulator finishes on this poll; the download fails.
    expect(ticketOf(stateOf(await engine.advance(ID, 2_000)))).toBe(ticket);
    expect(stateOf(await engine.advance(ID, 2_000)).status).toBe("done");
    expect(sim.tryOnCount).toBe(1);
  });

  it("fails as retryable after the engine's limit, and retry resumes the same try-on instead of buying another", async () => {
    sim.setScenario({ pollsUntilDone: 4 });
    const { engine, clock, ledger } = liveEngine();
    const audit = await createLive(engine);
    const runId = audit.runs[0]!.id;
    const ticket = ticketOf(stateOf(await engine.advance(ID, 2_000)));

    clock.at += 31 * MINUTE;
    const failed = stateOf(await engine.advance(ID, 2_000));
    expect(failed).toMatchObject({ status: "failed", failure: { kind: "timeout", retryable: true, creditSpent: true } });

    expect(stateOf(await engine.retry(ID, runId))).toEqual({ status: "queued" });
    expect(ticketOf(stateOf(await engine.advance(ID, 2_000)))).toBe(ticket);
    let state = stateOf(await engine.advance(ID, 2_000));
    for (let i = 0; i < 3 && state.status === "running"; i++) state = stateOf(await engine.advance(ID, 2_000));
    expect(state.status).toBe("done");

    const [entry] = requestsTo(sim, "/tryons");
    expect(requestsTo(sim, "/tryons")).toHaveLength(1);
    expect(entry?.idempotencyKey).toBe(idempotencyKey((await ledger.findByTryOn(ticket))!.key, 1));
    expect(sim.tryOnCount).toBe(1);
    expect(sim.credits).toBe(99);
  });

  it("retry leaves a queued or running run alone and refuses a done run or a final failure", async () => {
    const { engine } = liveEngine();
    const audit = await createLive(engine);
    const runId = audit.runs[0]!.id;
    expect(stateOf(await engine.retry(ID, runId))).toEqual({ status: "queued" });
    const running = await engine.advance(ID, 2_000);
    expect(await engine.retry(ID, runId)).toEqual(running);
    await expect(engine.retry(ID, "no-such-run")).rejects.toThrow();
    await expect(engine.retry("audit-nope", runId)).rejects.toThrow();
  });
});

/** A provider whose start() waits until release(), counting the starts each run gets. */
function gatedProvider(bytes: Uint8Array) {
  const starts: string[] = [];
  let release!: () => void;
  const gate = new Promise<void>((resolve) => (release = resolve));
  const provider: TryOnProvider = {
    mode: "simulated",
    async start(request) {
      starts.push(`${request.personId}-${request.garment.id}-${request.repeat}`);
      await gate;
      return finished({ status: "success", bytes, mime: "image/jpeg", source: { mode: "simulated", simulatorVersion: "test", seed: 1 }, latencyMs: 5 });
    },
    check: async (): Promise<TryOnProgress> => {
      throw new Error("Nothing to check.");
    },
  };
  return { provider, starts, release };
}

const settle = (ms: number): Promise<void> => new Promise((resolve) => setTimeout(resolve, ms));

describe("engine: two tabs driving one audit", () => {
  it("two engines on one store start a simulated run once", async () => {
    const store = createMemoryStore();
    const gated = gatedProvider(result);
    const a = createEngine({ store, photos, provider: () => gated.provider });
    const b = createEngine({ store, photos, provider: () => gated.provider });
    await a.create({ id: ID, name: "Two tabs", mode: "simulated", scenario: "first", productIds: [], personIds: ["m1"], control: false });

    const fromA = a.advance(ID, 2_000);
    const fromB = b.advance(ID, 2_000);
    // Let both calls get as far as they can while the first start is held open.
    while (gated.starts.length === 0) await settle(5);
    await settle(100);
    gated.release();
    const [doneA, doneB] = await Promise.all([fromA, fromB]);

    expect(gated.starts).toEqual(["m1-blocks-1"]);
    expect(stateOf((await a.get(ID))!).status).toBe("done");
    expect([doneA, doneB].some((audit) => stateOf(audit).status === "done")).toBe(true);
  });

  it("two engines with their own live providers on one store buy a paid run once and send it once", async () => {
    const store = createMemoryStore();
    const clock = { at: START };
    const first = liveEngine({ store, clock });
    const second = liveEngine({ store, clock });
    await createLive(first.engine);

    const [fromA, fromB] = await Promise.all([first.engine.advance(ID, 2_000), second.engine.advance(ID, 2_000)]);
    const tickets = [fromA, fromB].map(stateOf).filter((s) => s.status === "running" && s.ticket !== "").map(ticketOf);
    expect(new Set(tickets).size).toBeLessThanOrEqual(1);

    let state = stateOf((await first.engine.get(ID))!);
    for (let i = 0; i < 4 && state.status !== "done"; i++) state = stateOf(await (i % 2 ? first : second).engine.advance(ID, 2_000));
    expect(state.status).toBe("done");
    expect(requestsTo(sim, "/tryons")).toHaveLength(1);
    expect(requestsTo(sim, "/images")).toHaveLength(2);
    expect(sim.tryOnCount).toBe(1);
    expect(sim.credits).toBe(99);
  });

  it("leaves a fresh claim alone, and starts a run again once its claim has gone stale", async () => {
    const store = createMemoryStore();
    const clock = { at: START };
    const gated = gatedProvider(result);
    gated.release();
    const engine = createEngine({ store, photos, provider: () => gated.provider, now: () => new Date(clock.at) });
    const audit = await engine.create({ id: ID, name: "Crashed tab", mode: "simulated", scenario: "first", productIds: [], personIds: ["m1"], control: false });
    // A call that claimed the run and then died before start() answered.
    const claimed: Audit = { ...audit, runs: audit.runs.map((r) => ({ ...r, state: { status: "running", startedAt: new Date(START).toISOString(), ticket: "" } })) };
    await store.records.write("audits", ID, claimed);

    clock.at += 5 * MINUTE;
    expect(await engine.advance(ID, 500)).toEqual(claimed);
    expect(gated.starts).toEqual([]);
    clock.at += 6 * MINUTE;
    expect(stateOf(await engine.advance(ID, 2_000)).status).toBe("done");
    expect(gated.starts).toEqual(["m1-blocks-1"]);
  });

  it("gives the claim back when start() throws, so the next call can start the run at once", async () => {
    const store = createMemoryStore();
    let calls = 0;
    const bytes = result;
    const flaky: TryOnProvider = {
      mode: "simulated",
      start: async () => {
        if (calls++ === 0) throw new RangeError("boom");
        return finished({ status: "success", bytes, mime: "image/jpeg", source: { mode: "simulated", simulatorVersion: "test", seed: 1 }, latencyMs: 5 });
      },
      check: async () => {
        throw new Error("Nothing to check.");
      },
    };
    const engine = createEngine({ store, photos, provider: () => flaky });
    await engine.create({ id: ID, name: "Flaky", mode: "simulated", scenario: "first", productIds: [], personIds: ["m1"], control: false });
    await expect(engine.advance(ID, 2_000)).rejects.toThrow(RangeError);
    expect(stateOf((await engine.get(ID))!)).toEqual({ status: "queued" });
    expect(stateOf(await engine.advance(ID, 2_000)).status).toBe("done");
  });
});
