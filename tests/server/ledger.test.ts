import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import type { CreditLedger, LedgerEntry, RecordStore } from "@/server/contracts";
import { createLedger, imagesInLedger } from "@/server/ledger";
import { createFileStore } from "@/server/store/file-store";
import { createMemoryStore } from "@/server/store/memory-store";

const HASH_A = "a".repeat(64);
const HASH_B = "b".repeat(64);
const result = (image: string): NonNullable<LedgerEntry["result"]> => ({
  image,
  mime: "image/jpeg",
  capturedAt: "2026-12-24T07:00:00.000Z",
  latencyMs: 1234,
});

let clock = 0;
const now = (): Date => new Date(Date.UTC(2026, 11, 24, 7, 0, clock++));
const ledgerOn = (records: RecordStore, budget = 100): CreditLedger => createLedger(records, { budget, now });
const memoryLedger = (budget = 100): CreditLedger => ledgerOn(createMemoryStore().records, budget);

let root = "";
beforeEach(async () => {
  clock = 0;
  root = await mkdtemp(path.join(tmpdir(), "lla-ledger-"));
});
afterEach(async () => {
  await rm(root, { recursive: true, force: true, maxRetries: 5, retryDelay: 50 });
});

describe("reserve", () => {
  it("saves a new key as reserved, attempt 1, and returns fresh", async () => {
    const ledger = memoryLedger();
    const r = await ledger.reserve("k1", "demo");
    expect(r.status).toBe("fresh");
    expect(await ledger.find("k1")).toEqual({
      key: "k1",
      attempt: 1,
      purpose: "demo",
      state: "reserved",
      tryOnId: null,
      result: null,
      createdAt: "2026-12-24T07:00:00.000Z",
      updatedAt: "2026-12-24T07:00:00.000Z",
    });
  });

  it("returns the existing entry for a reserved or spent key and changes nothing", async () => {
    const ledger = memoryLedger();
    await ledger.reserve("k1", "demo");
    const again = await ledger.reserve("k1", "demo");
    expect(again.status).toBe("existing");
    await ledger.attachTryOn("k1", { attempt: 1, tryOnId: "t1" });
    await ledger.settle("k1", result(HASH_A));
    const before = await ledger.find("k1");
    const spent = await ledger.reserve("k1", "demo");
    expect(spent).toEqual({ status: "existing", entry: before });
    expect(await ledger.find("k1")).toEqual(before);
    expect((await ledger.summary()).used).toBe(1);
  });

  it("starts the next attempt on a refunded key with no try-on id or result", async () => {
    const ledger = memoryLedger();
    await ledger.reserve("k1", "demo");
    await ledger.attachTryOn("k1", { attempt: 1, tryOnId: "t1" });
    await ledger.refund("k1", { attempt: 1, tryOnId: "t1" });
    const r = await ledger.reserve("k1", "demo");
    expect(r.status).toBe("fresh");
    if (r.status !== "fresh") return;
    expect(r.entry).toMatchObject({ attempt: 2, state: "reserved", tryOnId: null, result: null });
    expect(r.entry.createdAt).toBe("2026-12-24T07:00:00.000Z");
  });

  it("blocks a new key when the total budget is used up", async () => {
    const ledger = memoryLedger(2);
    await ledger.reserve("k1", "demo");
    await ledger.reserve("k2", "demo");
    expect(await ledger.reserve("k3", "demo")).toEqual({ status: "blocked", reason: "total-budget" });
    expect(await ledger.find("k3")).toBeNull();
  });

  it("blocks a new key when its purpose has used its planned credits", async () => {
    const ledger = memoryLedger();
    for (let i = 0; i < 6; i++) expect((await ledger.reserve(`k${i}`, "first-test")).status).toBe("fresh");
    expect(await ledger.reserve("k6", "first-test")).toEqual({ status: "blocked", reason: "purpose-budget" });
    expect((await ledger.reserve("k6", "demo")).status).toBe("fresh");
  });

  it("checks the total budget before the purpose budget", async () => {
    const ledger = memoryLedger(6);
    for (let i = 0; i < 6; i++) await ledger.reserve(`k${i}`, "first-test");
    expect(await ledger.reserve("k6", "first-test")).toEqual({ status: "blocked", reason: "total-budget" });
  });

  it("checks the budget again before retrying a refunded key", async () => {
    const ledger = memoryLedger(1);
    await ledger.reserve("k1", "demo");
    await ledger.refund("k1", { attempt: 1, tryOnId: null });
    await ledger.reserve("k2", "demo");
    expect(await ledger.reserve("k1", "demo")).toEqual({ status: "blocked", reason: "total-budget" });
    expect((await ledger.find("k1"))?.state).toBe("refunded");
  });

  it("refuses an empty key or an unknown purpose", async () => {
    const ledger = memoryLedger();
    await expect(ledger.reserve("", "demo")).rejects.toThrow();
    // @ts-expect-error: checking the runtime guard against callers that skip type checks
    await expect(ledger.reserve("k1", "free")).rejects.toThrow();
  });
});

describe("attachTryOn", () => {
  it("refuses a try-on id that already belongs to another entry", async () => {
    const ledger = memoryLedger();
    await ledger.reserve("k1", "demo");
    await ledger.reserve("k2", "demo");
    await ledger.attachTryOn("k1", { attempt: 1, tryOnId: "t1" });
    await expect(ledger.attachTryOn("k2", { attempt: 1, tryOnId: "t1" })).rejects.toThrow(/already belongs/);
  });

  it("takes a refunded attempt back when a try-on turns up for it after all", async () => {
    const ledger = memoryLedger();
    await ledger.reserve("k1", "demo");
    await ledger.refund("k1", { attempt: 1, tryOnId: null });
    expect((await ledger.summary()).used).toBe(0);
    // Another worker's create was still on its way when this attempt was refunded, and Clothsy charged for it.
    expect(await ledger.attachTryOn("k1", { attempt: 1, tryOnId: "t9" })).toMatchObject({ state: "reserved", attempt: 1, tryOnId: "t9" });
    expect((await ledger.summary()).used).toBe(1);
  });

  it("uses the same attempt again when nothing was ever started for it", async () => {
    const ledger = memoryLedger();
    await ledger.reserve("k1", "demo");
    await ledger.refund("k1", { attempt: 1, tryOnId: null });
    // The same attempt means the same Idempotency-Key, so a create still on its way cannot be bought twice.
    expect(await ledger.reserve("k1", "demo")).toMatchObject({ status: "fresh", entry: { attempt: 1, state: "reserved" } });
  });

  it("changes nothing when the entry has moved on to a later attempt", async () => {
    const ledger = memoryLedger();
    await ledger.reserve("k1", "demo");
    await ledger.attachTryOn("k1", { attempt: 1, tryOnId: "t1" });
    await ledger.refund("k1", { attempt: 1, tryOnId: "t1" });
    await ledger.reserve("k1", "demo");
    expect(await ledger.attachTryOn("k1", { attempt: 1, tryOnId: "t1" })).toMatchObject({ attempt: 2, state: "reserved", tryOnId: null });
  });

  it("throws for a key that was never reserved", async () => {
    await expect(memoryLedger().attachTryOn("missing", { attempt: 1, tryOnId: "t1" })).rejects.toThrow();
  });

  it("saves the id, allows the same id again and throws for a different id", async () => {
    const ledger = memoryLedger();
    await ledger.reserve("k1", "demo");
    await ledger.attachTryOn("k1", { attempt: 1, tryOnId: "t1" });
    await expect(ledger.attachTryOn("k1", { attempt: 1, tryOnId: "t1" })).resolves.toMatchObject({ tryOnId: "t1" });
    await expect(ledger.attachTryOn("k1", { attempt: 1, tryOnId: "t2" })).rejects.toThrow();
    expect((await ledger.find("k1"))?.tryOnId).toBe("t1");
    expect((await ledger.findByTryOn("t1"))?.key).toBe("k1");
    expect(await ledger.findByTryOn("t2")).toBeNull();
  });
});

describe("settle", () => {
  it("marks a reserved entry spent with its result", async () => {
    const ledger = memoryLedger();
    await ledger.reserve("k1", "demo");
    await ledger.settle("k1", result(HASH_A));
    expect(await ledger.find("k1")).toMatchObject({ state: "spent", result: result(HASH_A) });
  });

  it("accepts settling a spent entry with the same image and throws for a different image", async () => {
    const ledger = memoryLedger();
    await ledger.reserve("k1", "demo");
    await ledger.settle("k1", result(HASH_A));
    await expect(ledger.settle("k1", result(HASH_A))).resolves.toBeUndefined();
    await expect(ledger.settle("k1", result(HASH_B))).rejects.toThrow();
    expect((await ledger.find("k1"))?.result?.image).toBe(HASH_A);
  });

  it("throws when settling a refunded or unknown entry", async () => {
    const ledger = memoryLedger();
    await ledger.reserve("k1", "demo");
    await ledger.refund("k1", { attempt: 1, tryOnId: null });
    await expect(ledger.settle("k1", result(HASH_A))).rejects.toThrow();
    await expect(ledger.settle("nope", result(HASH_A))).rejects.toThrow();
  });

  it("refuses a result whose image is not a content hash", async () => {
    const ledger = memoryLedger();
    await ledger.reserve("k1", "demo");
    await expect(ledger.settle("k1", result("not-a-hash"))).rejects.toThrow();
    expect((await ledger.find("k1"))?.state).toBe("reserved");
  });
});

describe("refund", () => {
  it("keeps a joined reservation until the attached try-on is confirmed failed", async () => {
    const { records } = createMemoryStore();
    const a = ledgerOn(records, 1);
    const b = ledgerOn(records, 1);
    await a.reserve("shared", "demo");
    expect((await b.reserve("shared", "demo")).status).toBe("existing");
    for (const worker of [a, b]) {
      expect((await worker.refund("shared", { attempt: 1, tryOnId: null })).status).toBe("kept");
      expect((await worker.reserve("other", "demo")).status).toBe("blocked");
    }
    await b.attachTryOn("shared", { attempt: 1, tryOnId: "job" });
    expect((await b.refund("shared", { attempt: 1, tryOnId: "job" })).status).toBe("refunded");
    expect((await a.reserve("shared", "demo")).status).toBe("fresh");
    expect((await a.refund("shared", { attempt: 2, tryOnId: null })).status).toBe("refunded");
  });

  it("frees the attempt it names when no try-on is attached, and refunding twice is fine", async () => {
    const ledger = memoryLedger();
    await ledger.reserve("k1", "demo");
    const first = await ledger.refund("k1", { attempt: 1, tryOnId: null });
    expect(first).toMatchObject({ status: "refunded", entry: { state: "refunded", attempt: 1 } });
    expect(await ledger.refund("k1", { attempt: 1, tryOnId: null })).toMatchObject({ status: "refunded" });
    expect((await ledger.find("k1"))?.state).toBe("refunded");
    expect((await ledger.summary()).used).toBe(0);
  });

  it("refunds a failed try-on when it names the try-on that is attached", async () => {
    const ledger = memoryLedger();
    await ledger.reserve("k1", "demo");
    await ledger.attachTryOn("k1", { attempt: 1, tryOnId: "t1" });
    expect(await ledger.refund("k1", { attempt: 1, tryOnId: "t1" })).toMatchObject({ status: "refunded", entry: { state: "refunded", tryOnId: "t1" } });
  });

  // Worker A reserved and stalled; worker B found the reservation and attached its try-on. A's late refund must not free it.
  it("changes nothing and returns the current entry when another worker attached a try-on meanwhile", async () => {
    const ledger = memoryLedger();
    await ledger.reserve("k1", "demo");
    await ledger.attachTryOn("k1", { attempt: 1, tryOnId: "t1" });
    const before = await ledger.find("k1");
    expect(await ledger.refund("k1", { attempt: 1, tryOnId: null })).toEqual({ status: "kept", entry: before });
    expect(await ledger.find("k1")).toEqual(before);
    expect(await ledger.reserve("k1", "demo")).toEqual({ status: "existing", entry: before });
    expect((await ledger.summary()).used).toBe(1);
  });

  it("changes nothing when the entry has moved on to a later attempt", async () => {
    const ledger = memoryLedger();
    await ledger.reserve("k1", "demo");
    await ledger.attachTryOn("k1", { attempt: 1, tryOnId: "t1" });
    await ledger.refund("k1", { attempt: 1, tryOnId: "t1" });
    await ledger.reserve("k1", "demo");
    const late = await ledger.refund("k1", { attempt: 1, tryOnId: null });
    expect(late).toMatchObject({ status: "kept", entry: { attempt: 2, state: "reserved" } });
    expect((await ledger.find("k1"))?.state).toBe("reserved");
  });

  it("changes nothing on a spent entry and throws for an unknown one", async () => {
    const ledger = memoryLedger();
    await ledger.reserve("k1", "demo");
    await ledger.attachTryOn("k1", { attempt: 1, tryOnId: "t1" });
    await ledger.settle("k1", result(HASH_A));
    expect(await ledger.refund("k1", { attempt: 1, tryOnId: "t1" })).toMatchObject({ status: "kept", entry: { state: "spent" } });
    expect((await ledger.find("k1"))?.state).toBe("spent");
    await expect(ledger.refund("nope", { attempt: 1, tryOnId: null })).rejects.toThrow();
  });
});

describe("discard", () => {
  const spent = async (ledger: CreditLedger, key: string, tryOnId: string, image: string): Promise<void> => {
    await ledger.reserve(key, "reserve");
    await ledger.attachTryOn(key, { attempt: 1, tryOnId: tryOnId });
    await ledger.settle(key, result(image));
  };

  it("marks a spent entry whose picture was deleted, keeps its credit used, and buys a new attempt next time", async () => {
    const ledger = memoryLedger();
    await spent(ledger, "k1", "t1", HASH_A);
    expect(await ledger.discard(HASH_A)).toBe(1);
    expect(await ledger.find("k1")).toMatchObject({ state: "discarded", attempt: 1, tryOnId: "t1", result: null });
    expect((await ledger.summary()).used).toBe(1);

    const again = await ledger.reserve("k1", "reserve");
    expect(again).toMatchObject({ status: "fresh", entry: { attempt: 2, state: "reserved", tryOnId: null, result: null } });
    expect((await ledger.find("k1"))?.retired).toEqual([{ attempt: 1, purpose: "reserve", tryOnId: "t1" }]);
    const s = await ledger.summary();
    expect(s.used).toBe(2);
    expect(s.byPurpose.reserve.used).toBe(2);
    expect(await ledger.findByTryOn("t1")).toBeNull();
  });

  it("checks the budget, counting the discarded attempt, before buying again", async () => {
    const ledger = memoryLedger(1);
    await spent(ledger, "k1", "t1", HASH_A);
    await ledger.discard(HASH_A);
    expect(await ledger.reserve("k1", "reserve")).toEqual({ status: "blocked", reason: "total-budget" });
    expect((await ledger.find("k1"))?.state).toBe("discarded");
  });

  it("leaves entries with other pictures alone, and lists the pictures it still points to", async () => {
    const { records } = createMemoryStore();
    const ledger = ledgerOn(records);
    await spent(ledger, "k1", "t1", HASH_A);
    await spent(ledger, "k2", "t2", HASH_B);
    expect(await imagesInLedger(records)).toEqual(new Set([HASH_A, HASH_B]));
    expect(await ledger.discard(HASH_A)).toBe(1);
    expect(await ledger.discard("c".repeat(64))).toBe(0);
    expect((await ledger.find("k2"))?.state).toBe("spent");
    expect(await imagesInLedger(records)).toEqual(new Set([HASH_B]));
  });

  it("does not refund, attach to or settle a discarded entry", async () => {
    const ledger = memoryLedger();
    await spent(ledger, "k1", "t1", HASH_A);
    await ledger.discard(HASH_A);
    expect(await ledger.refund("k1", { attempt: 1, tryOnId: "t1" })).toMatchObject({ status: "kept", entry: { state: "discarded" } });
    await expect(ledger.attachTryOn("k1", { attempt: 1, tryOnId: "t9" })).rejects.toThrow(/discarded/);
    await expect(ledger.settle("k1", result(HASH_A))).rejects.toThrow(/discarded/);
  });
});

describe("summary and saved state", () => {
  it("counts reserved and spent entries as used and refunded entries as free", async () => {
    const ledger = memoryLedger(10);
    await ledger.reserve("a", "demo");
    await ledger.reserve("b", "demo");
    await ledger.settle("b", result(HASH_A));
    await ledger.reserve("c", "products");
    await ledger.refund("c", { attempt: 1, tryOnId: null });
    const s = await ledger.summary();
    expect(s).toMatchObject({ budget: 10, used: 2, left: 8 });
    expect(s.byPurpose).toEqual({
      "first-test": { planned: 6, used: 0 },
      calibration: { planned: 30, used: 0 },
      demo: { planned: 30, used: 2 },
      products: { planned: 14, used: 0 },
      reserve: { planned: 20, used: 0 },
    });
  });

  it("keeps everything in one record, ledger/credits", async () => {
    const { records } = createMemoryStore();
    const ledger = ledgerOn(records);
    await ledger.reserve("a", "demo");
    await ledger.reserve("b", "calibration");
    expect(await records.list("ledger")).toEqual(["credits"]);
  });

  it("throws instead of starting over when the saved ledger does not match the schema", async () => {
    const { records } = createMemoryStore();
    await records.write("ledger", "credits", { entries: "lost" });
    const ledger = ledgerOn(records);
    await expect(ledger.reserve("k1", "demo")).rejects.toThrow(/ledger/i);
    await expect(ledger.summary()).rejects.toThrow(/ledger/i);
    expect(await records.read("ledger", "credits")).toEqual({ entries: "lost" });
  });

  it("refuses a budget that is not a whole number of zero or more", () => {
    const { records } = createMemoryStore();
    expect(() => createLedger(records, { budget: -1 })).toThrow();
    expect(() => createLedger(records, { budget: 1.5 })).toThrow();
  });
});

type Setup = [string, () => [CreditLedger, CreditLedger]];
const setups: Setup[] = [
  ["the memory store", () => {
    const ledger = memoryLedger(5);
    return [ledger, ledger];
  }],
  ["the file store", () => {
    const ledger = ledgerOn(createFileStore(root).records, 5);
    return [ledger, ledger];
  }],
  ["two file-store objects on the same folder", () => [
    ledgerOn(createFileStore(root).records, 5),
    ledgerOn(createFileStore(root).records, 5),
  ]],
];

describe.each(setups)("parallel reserve on %s", (_name, make) => {
  it("25 parallel calls for the same key give exactly one fresh", async () => {
    const [a, b] = make();
    const results = await Promise.all(
      Array.from({ length: 25 }, (_, i) => (i % 2 === 0 ? a : b).reserve("same", "demo")),
    );
    expect(results.filter((r) => r.status === "fresh")).toHaveLength(1);
    expect(results.filter((r) => r.status === "existing")).toHaveLength(24);
    expect((await a.summary()).used).toBe(1);
  });

  it("with budget 5, 25 parallel calls for different keys give exactly 5 fresh", async () => {
    const [a, b] = make();
    const results = await Promise.all(
      Array.from({ length: 25 }, (_, i) => (i % 2 === 0 ? a : b).reserve(`key-${i}`, "calibration")),
    );
    expect(results.filter((r) => r.status === "fresh")).toHaveLength(5);
    expect(results.filter((r) => r.status === "blocked")).toHaveLength(20);
    expect((await b.summary()).used).toBe(5);
  });
});
