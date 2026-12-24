import sharp from "sharp";
import { beforeAll, describe, expect, it, vi } from "vitest";
import type { Audit, Failure, RunState } from "@/core/domain";
import type { ImageInput, TryOnOutcome, TryOnProgress, TryOnProvider, TryOnRequest } from "@/server/contracts";
import { AuditMissing, createEngine, type NewAudit } from "@/server/engine";
import type { PhotoSource } from "@/server/photos";
import { createMemoryStore, sha256Hex } from "@/server/store/memory-store";

const PRODUCTS = ["harbor-stripe-tee", "halfmoon-logo-tee", "everyday-ochre-tee", "fern-print-top", "orchard-check-top", "boxy-block-tee"];
const [P0, P1] = PRODUCTS as [string, string];

const jpeg = async (grey: number): Promise<Uint8Array> =>
  new Uint8Array(await sharp({ create: { width: 96, height: 144, channels: 3, background: { r: grey, g: grey, b: grey } } }).jpeg({ quality: 80 }).toBuffer());

let RESULT: Uint8Array;
let OTHER: Uint8Array;
let photos: PhotoSource;
beforeAll(async () => {
  RESULT = await jpeg(200);
  OTHER = await jpeg(30);
  const bytes = await jpeg(120);
  const photo: ImageInput = { bytes, mime: "image/jpeg", hash: sha256Hex(bytes) };
  photos = { photo: async () => photo };
});

const success = (bytes: Uint8Array): TryOnOutcome => ({ status: "success", bytes, mime: "image/jpeg", source: { mode: "simulated", simulatorVersion: "1", seed: 1 }, latencyMs: 25 });
const runIdOf = (r: TryOnRequest): string => `${r.personId}-${r.garment.id}-${r.repeat}`;

interface Fake extends TryOnProvider {
  /** Run ids in the order start() was called. */
  starts: string[];
  checks: string[];
  /** Most pending try-ons open at one time. */
  maxInFlight: number;
  /** The next check() of this run finishes it. */
  finish(runId: string): void;
}

/** Answers at once, unless `slow` says the run should stay pending until finish(). */
function fake(options: { slow?: (runId: string) => boolean; outcome?: (runId: string) => TryOnOutcome } = {}): Fake {
  const slow = options.slow ?? (() => false);
  const outcome = options.outcome ?? (() => success(RESULT));
  const open = new Set<string>();
  const ready = new Set<string>();
  const f: Fake = {
    mode: "simulated", starts: [], checks: [], maxInFlight: 0,
    async start(request) {
      const id = runIdOf(request);
      f.starts.push(id);
      if (!slow(id)) return { status: "finished", outcome: outcome(id) };
      open.add(id);
      f.maxInFlight = Math.max(f.maxInFlight, open.size);
      return { status: "pending", ticket: `t-${id}` };
    },
    async check(ticket) {
      f.checks.push(ticket);
      const id = ticket.slice(2);
      if (!ready.has(id)) return { status: "pending", ticket };
      open.delete(id);
      return { status: "finished", outcome: outcome(id) };
    },
    finish: (id) => void ready.add(id),
  };
  return f;
}

/** A clock that only moves when the test moves it. */
function clock(start = "2026-12-24T14:00:00.000Z") {
  let at = start;
  return { now: () => new Date(at), set: (iso: string) => void (at = iso) };
}

function setup(provider: TryOnProvider | null) {
  const store = createMemoryStore();
  const time = clock();
  let current = provider;
  const engine = createEngine({ store, photos, provider: () => current, now: time.now });
  return { store, engine, time, use: (p: TryOnProvider | null) => void (current = p) };
}

const input = (parts: Partial<NewAudit> = {}): NewAudit => ({ id: "audit-test", name: "Test", mode: "simulated", productIds: [P0], personIds: ["m1"], ...parts });
const statusOf = (a: Audit): Record<string, RunState["status"]> => Object.fromEntries(a.runs.map((r) => [r.id, r.state.status]));
const stateOf = (a: Audit, runId: string): RunState => a.runs.find((r) => r.id === runId)!.state;

describe("engine order", () => {
  it("starts no product before the test shirt of the same person has finished or failed", async () => {
    const provider = fake({ slow: (id) => id.includes("-blocks-") });
    const { engine } = setup(provider);
    await engine.create(input({ personIds: ["m1", "m2"] }));

    let a = await engine.advance("audit-test");
    expect(provider.starts).toEqual(["m1-blocks-1", "m2-blocks-1"]);
    expect(statusOf(a)).toEqual({ "m1-blocks-1": "running", [`m1-${P0}-1`]: "queued", "m2-blocks-1": "running", [`m2-${P0}-1`]: "queued" });

    provider.finish("m1-blocks-1");
    a = await engine.advance("audit-test");
    expect(provider.starts).toEqual(["m1-blocks-1", "m2-blocks-1", `m1-${P0}-1`]);
    expect(statusOf(a)).toEqual({ "m1-blocks-1": "done", [`m1-${P0}-1`]: "done", "m2-blocks-1": "running", [`m2-${P0}-1`]: "queued" });
  });

  it("starts the products once the shirt failed", async () => {
    const refused: TryOnOutcome = { status: "failed", failure: { kind: "photo-refused", message: "No.", retryable: false, creditSpent: false } };
    const provider = fake({ slow: (id) => id.includes("-blocks-"), outcome: (id) => (id.includes("-blocks-") ? refused : success(RESULT)) });
    const { engine } = setup(provider);
    await engine.create(input());
    await engine.advance("audit-test");
    expect(provider.starts).toEqual(["m1-blocks-1"]);
    provider.finish("m1-blocks-1");
    const a = await engine.advance("audit-test");
    expect(provider.starts).toEqual(["m1-blocks-1", `m1-${P0}-1`]);
    expect(statusOf(a)).toEqual({ "m1-blocks-1": "failed", [`m1-${P0}-1`]: "done" });
  });

  it("keeps at most 4 paid try-ons in flight", async () => {
    const provider = fake({ slow: (id) => !id.includes("-blocks-") });
    const { engine } = setup(provider);
    await engine.create(input({ productIds: PRODUCTS }));
    const running = (a: Audit): string[] => a.runs.filter((r) => r.state.status === "running").map((r) => r.id);

    let a = await engine.advance("audit-test");
    expect(provider.starts).toEqual(["m1-blocks-1", ...PRODUCTS.slice(0, 4).map((p) => `m1-${p}-1`)]);
    expect(running(a)).toHaveLength(4);

    a = await engine.advance("audit-test");
    expect(provider.starts).toHaveLength(5);
    expect(provider.checks).toHaveLength(4);

    provider.finish(`m1-${PRODUCTS[0]}-1`);
    provider.finish(`m1-${PRODUCTS[1]}-1`);
    a = await engine.advance("audit-test");
    expect(provider.starts).toEqual(["m1-blocks-1", ...PRODUCTS.map((p) => `m1-${p}-1`)]);
    expect(running(a)).toEqual(PRODUCTS.slice(2).map((p) => `m1-${p}-1`));

    for (const p of PRODUCTS) provider.finish(`m1-${p}-1`);
    a = await engine.advance("audit-test");
    expect(Object.values(statusOf(a))).toEqual(Array(7).fill("done"));
    expect(provider.maxInFlight).toBe(4);
  });
});

describe("engine repeats", () => {
  it("can advance again and again without starting a run twice", async () => {
    const provider = fake({ slow: (id) => id.endsWith("-2") });
    const { engine } = setup(provider);
    await engine.create(input({ productIds: [P0, P1], personIds: ["m1", "m2"], repeats: 2, control: true }));
    const first = await engine.advance("audit-test");
    for (let i = 0; i < 4; i++) expect(await engine.advance("audit-test")).toEqual(first);
    expect(first.runs).toHaveLength(12);
    expect(provider.starts).toHaveLength(12);
    expect(new Set(provider.starts).size).toBe(12);
    expect(first.runs.filter((r) => r.state.status === "running").map((r) => r.id)).toEqual([`m1-${P0}-2`, `m1-${P1}-2`, `m2-${P0}-2`, `m2-${P1}-2`]);
  });

  it("checks a pending ticket and does not restart it", async () => {
    const provider = fake({ slow: () => true });
    const { engine, time } = setup(provider);
    await engine.create(input({ productIds: [] }));

    time.set("2026-12-24T14:01:00.000Z");
    let a = await engine.advance("audit-test");
    const started = { status: "running", startedAt: "2026-12-24T14:01:00.000Z", ticket: "t-m1-blocks-1" };
    expect(stateOf(a, "m1-blocks-1")).toEqual(started);

    time.set("2026-12-24T14:02:00.000Z");
    a = await engine.advance("audit-test");
    expect(stateOf(a, "m1-blocks-1")).toEqual(started);
    expect([provider.starts, provider.checks]).toEqual([["m1-blocks-1"], ["t-m1-blocks-1"]]);

    provider.finish("m1-blocks-1");
    time.set("2026-12-24T14:03:00.000Z");
    a = await engine.advance("audit-test");
    expect(stateOf(a, "m1-blocks-1")).toMatchObject({ status: "done", startedAt: "2026-12-24T14:01:00.000Z", finishedAt: "2026-12-24T14:03:00.000Z", latencyMs: 25 });
    expect([provider.starts, provider.checks]).toEqual([["m1-blocks-1"], ["t-m1-blocks-1", "t-m1-blocks-1"]]);
  });
});

describe("engine failures", () => {
  it("stores a failed run with its message and goes on with the others", async () => {
    const failure: Failure = { kind: "garment-refused", message: "The engine could not read this garment.", retryable: false, creditSpent: true };
    const provider = fake({ outcome: (id) => (id === `m1-${P0}-1` ? { status: "failed", failure } : success(RESULT)) });
    const { engine, time } = setup(provider);
    await engine.create(input({ productIds: [P0, P1] }));
    time.set("2026-12-24T14:05:00.000Z");
    const a = await engine.advance("audit-test");
    expect(stateOf(a, `m1-${P0}-1`)).toEqual({ status: "failed", finishedAt: "2026-12-24T14:05:00.000Z", failure });
    expect(statusOf(a)).toEqual({ "m1-blocks-1": "done", [`m1-${P0}-1`]: "failed", [`m1-${P1}-1`]: "done" });
  });

  // BUG src/server/engine.ts:90: measure() throwing on unreadable result bytes escapes advance(), so the run stays queued and blocks the audit.
  it.fails("stores a result it cannot read as failed and goes on with the others", async () => {
    const provider = fake({ outcome: (id) => success(id === `m1-${P0}-1` ? new Uint8Array([1, 2, 3, 4]) : RESULT) });
    const { engine } = setup(provider);
    await engine.create(input({ productIds: [P0, P1] }));
    const a = await engine.advance("audit-test");
    expect(statusOf(a)).toEqual({ "m1-blocks-1": "done", [`m1-${P0}-1`]: "failed", [`m1-${P1}-1`]: "done" });
  });

  it.each<[string, () => TryOnProgress]>([
    ["another success", () => ({ status: "finished", outcome: { ...success(OTHER), latencyMs: 99 } })],
    ["a failure", () => ({ status: "finished", outcome: { status: "failed", failure: { kind: "timeout", message: "Too slow.", retryable: true, creditSpent: false } } })],
  ])("never overwrites a finished run with %s from a late check", async (_name, late) => {
    const answers: ((p: TryOnProgress) => void)[] = [];
    const provider: TryOnProvider = { mode: "simulated", start: async () => ({ status: "pending", ticket: "t1" }), check: () => new Promise((resolve) => answers.push(resolve)) };
    const { engine } = setup(provider);
    await engine.create(input({ productIds: [] }));
    await engine.advance("audit-test");

    const first = engine.advance("audit-test");
    const second = engine.advance("audit-test");
    await vi.waitFor(() => expect(answers).toHaveLength(2));
    answers[0]!({ status: "finished", outcome: success(RESULT) });
    const kept = stateOf(await first, "m1-blocks-1");
    answers[1]!(late());
    const after = await second;
    expect(kept).toMatchObject({ status: "done", image: sha256Hex(RESULT), latencyMs: 25 });
    expect(stateOf(after, "m1-blocks-1")).toEqual(kept);
    expect(stateOf((await engine.get("audit-test"))!, "m1-blocks-1")).toEqual(kept);
  });

  // BUG src/server/engine.ts:134: two advance() calls each pick the same queued run before either writes, so start() is called twice.
  it.fails("does not start the same run twice when two advance calls overlap", async () => {
    const provider = fake({ slow: () => true });
    const { engine } = setup(provider);
    await engine.create(input());
    await Promise.all([engine.advance("audit-test"), engine.advance("audit-test")]);
    expect(provider.starts).toEqual(["m1-blocks-1"]);
  });

  it("throws AuditMissing for an unknown id and creates nothing", async () => {
    const { engine } = setup(fake());
    await expect(engine.advance("no-such-audit")).rejects.toBeInstanceOf(AuditMissing);
    await expect(engine.override("no-such-audit", "a~m1", { verdict: "safe", note: "Fine by me." })).rejects.toBeInstanceOf(AuditMissing);
    expect(await engine.get("no-such-audit")).toBeNull();
  });

  it("marks queued runs not-configured when there is no provider, and leaves running ones alone", async () => {
    const provider = fake({ slow: () => true });
    const { engine, time, use } = setup(provider);
    await engine.create(input({ productIds: [P0, P1] }));
    await engine.advance("audit-test");
    use(null);
    time.set("2026-12-24T14:09:00.000Z");
    const a = await engine.advance("audit-test");
    const notConfigured = {
      status: "failed", finishedAt: "2026-12-24T14:09:00.000Z",
      failure: { kind: "not-configured", message: "No try-on key is set up here, so nothing was sent and nothing was spent.", retryable: false, creditSpent: false },
    };
    expect(a.runs.map((r) => r.state)).toEqual([{ status: "running", startedAt: "2026-12-24T14:00:00.000Z", ticket: "t-m1-blocks-1" }, notConfigured, notConfigured]);
    expect(provider.starts).toEqual(["m1-blocks-1"]);
  });
});

describe("engine storage", () => {
  it("stores result bytes unchanged under their own hash", async () => {
    const bytes = new Map<string, Uint8Array>();
    for (const [i, id] of ["m1-blocks-1", `m1-${P0}-1`, `m1-${P1}-1`].entries()) bytes.set(id, await jpeg(40 + i * 60));
    const { engine, store } = setup(fake({ outcome: (id) => success(bytes.get(id)!) }));
    await engine.create(input({ productIds: [P0, P1] }));
    const a = await engine.advance("audit-test");
    expect(a.runs.map((r) => r.state.status)).toEqual(["done", "done", "done"]);
    for (const run of a.runs) {
      if (run.state.status !== "done") continue;
      const given = bytes.get(run.id)!;
      expect(run.state.image).toBe(sha256Hex(given));
      const blob = await store.blobs.get(run.state.image);
      expect(blob?.mime).toBe("image/jpeg");
      expect(Buffer.from(blob!.bytes).equals(Buffer.from(given))).toBe(true);
    }
  });

  it("removes the record and its pictures", async () => {
    const { engine, store } = setup(fake());
    await engine.create(input());
    const a = await engine.advance("audit-test");
    const images = a.runs.flatMap((r) => (r.state.status === "done" ? [r.state.image] : []));
    expect(images).toHaveLength(2);
    await engine.remove("audit-test");
    expect(await engine.get("audit-test")).toBeNull();
    expect(await store.records.list("audits")).toEqual([]);
    for (const image of images) expect(await store.blobs.get(image)).toBeNull();
  });

  // BUG src/server/engine.ts:149: pictures are shared by hash, so removing one audit deletes another audit's identical pictures.
  it.fails("keeps pictures another audit still uses", async () => {
    const { engine, store } = setup(fake());
    await engine.create(input({ id: "audit-one" }));
    await engine.create(input({ id: "audit-two" }));
    await engine.advance("audit-one");
    const two = await engine.advance("audit-two");
    await engine.remove("audit-one");
    for (const run of two.runs) if (run.state.status === "done") expect(await store.blobs.get(run.state.image)).not.toBeNull();
  });
});
