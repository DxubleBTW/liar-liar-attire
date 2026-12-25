import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { createDailyCap, createRateLimiter } from "@/server/rate-limit";
import { createFileStore } from "@/server/store/file-store";
import { createMemoryStore } from "@/server/store/memory-store";

describe("createRateLimiter", () => {
  it("allows `limit` takes per window, then says when to retry", () => {
    let t = 1_000_000;
    const limiter = createRateLimiter({ limit: 3, windowMs: 60_000, now: () => t });
    expect(limiter.take("a")).toEqual({ ok: true, left: 2 });
    t += 10_000;
    expect(limiter.take("a")).toEqual({ ok: true, left: 1 });
    expect(limiter.take("a")).toEqual({ ok: true, left: 0 });
    expect(limiter.take("a")).toEqual({ ok: false, retryAfterSeconds: 50 });
    expect(limiter.take("b")).toEqual({ ok: true, left: 2 });
  });

  it("slides: a slot frees exactly when the oldest take leaves the window", () => {
    let t = 0;
    const limiter = createRateLimiter({ limit: 2, windowMs: 1000, now: () => t });
    limiter.take("a");
    t = 400;
    limiter.take("a");
    t = 999;
    expect(limiter.take("a")).toEqual({ ok: false, retryAfterSeconds: 1 });
    t = 1000;
    expect(limiter.take("a")).toEqual({ ok: true, left: 0 });
    t = 1399;
    expect(limiter.take("a").ok).toBe(false);
    t = 1400;
    expect(limiter.take("a").ok).toBe(true);
  });

  it("does not count refused takes", () => {
    let t = 0;
    const limiter = createRateLimiter({ limit: 1, windowMs: 1000, now: () => t });
    limiter.take("a");
    for (t = 100; t < 1000; t += 100) expect(limiter.take("a").ok).toBe(false);
    t = 1000;
    expect(limiter.take("a").ok).toBe(true);
  });

  it("forgets idle keys", () => {
    let t = 0;
    const limiter = createRateLimiter({ limit: 5, windowMs: 1000, now: () => t });
    for (let i = 0; i < 500; i++) limiter.take(`k${i}`);
    expect(limiter.size()).toBe(500);
    t = 5000;
    limiter.take("fresh");
    expect(limiter.size()).toBe(1);
  });

  it("holds at most 10,000 keys and drops the oldest", () => {
    let t = 0;
    const limiter = createRateLimiter({ limit: 1, windowMs: 3_600_000, now: () => t });
    limiter.take("first");
    expect(limiter.take("first").ok).toBe(false);
    for (let i = 0; i < 20_000; i++) {
      t++;
      limiter.take(`k${i}`);
    }
    expect(limiter.size()).toBe(10_000);
    expect(limiter.take("first").ok).toBe(true);
  });

  it("rejects nonsense settings", () => {
    expect(() => createRateLimiter({ limit: 0, windowMs: 1000 })).toThrow();
    expect(() => createRateLimiter({ limit: 1.5, windowMs: 1000 })).toThrow();
    expect(() => createRateLimiter({ limit: 1, windowMs: 0 })).toThrow();
  });
});

let root = "";
beforeEach(async () => {
  root = await mkdtemp(path.join(tmpdir(), "lla-cap-"));
});
afterEach(async () => {
  await rm(root, { recursive: true, force: true, maxRetries: 5, retryDelay: 50 });
});

describe("createDailyCap", () => {
  const day = (iso: string) => () => new Date(iso);

  it.each(["memory", "file"])("gives exactly 10 of 30 parallel takes with limit 10 (%s store)", async (kind) => {
    const records = kind === "memory" ? createMemoryStore().records : createFileStore(root).records;
    const cap = createDailyCap(records, { name: "live-tryons", limit: 10, now: day("2026-12-24T12:00:00Z") });
    const results = await Promise.all(Array.from({ length: 30 }, () => cap.take()));
    expect(results.filter((r) => r.ok)).toHaveLength(10);
    expect(results.filter((r) => r.ok).map((r) => r.left).sort((a, b) => a - b)).toEqual([0, 1, 2, 3, 4, 5, 6, 7, 8, 9]);
    expect(results.filter((r) => !r.ok).every((r) => r.left === 0)).toBe(true);
  });

  it("persists the count in the record store", async () => {
    const { records } = createMemoryStore();
    const now = day("2026-12-24T12:00:00Z");
    await createDailyCap(records, { name: "uploads", limit: 3, now }).take();
    await createDailyCap(records, { name: "uploads", limit: 3, now }).take();
    expect(await createDailyCap(records, { name: "uploads", limit: 3, now }).take()).toEqual({ ok: true, left: 0, day: "2026-12-24" });
    expect(await createDailyCap(records, { name: "other", limit: 3, now }).take()).toEqual({ ok: true, left: 2, day: "2026-12-24" });
  });

  it("starts again at midnight UTC", async () => {
    const { records } = createMemoryStore();
    let iso = "2026-12-24T23:59:59.999Z";
    const cap = createDailyCap(records, { name: "uploads", limit: 1, now: () => new Date(iso) });
    expect((await cap.take()).ok).toBe(true);
    expect(await cap.take()).toEqual({ ok: false, left: 0, day: "2026-12-24" });
    iso = "2026-12-25T00:00:00.000Z";
    expect(await cap.take()).toEqual({ ok: true, left: 0, day: "2026-12-25" });
  });

  it("takes several at once, all or nothing", async () => {
    const { records } = createMemoryStore();
    const cap = createDailyCap(records, { name: "credits", limit: 5, now: day("2026-12-24T12:00:00Z") });
    expect(await cap.take(3)).toEqual({ ok: true, left: 2, day: "2026-12-24" });
    expect(await cap.take(3)).toEqual({ ok: false, left: 2, day: "2026-12-24" });
    expect(await cap.take(2)).toEqual({ ok: true, left: 0, day: "2026-12-24" });
  });

  it("says what is left without taking, starts again each day, and lets nothing through when the record is damaged", async () => {
    const { records } = createMemoryStore();
    let iso = "2026-12-24T12:00:00Z";
    const cap = createDailyCap(records, { name: "credits", limit: 5, now: () => new Date(iso) });
    expect(await cap.left()).toBe(5);
    await cap.take(4);
    expect([await cap.left(), await cap.left()]).toEqual([1, 1]);
    iso = "2026-12-25T00:00:00Z";
    expect(await cap.left()).toBe(5);
    await records.write("daily-caps", "credits", { used: "many" });
    expect(await cap.left()).toBe(0);
  });

  it("does not apply a delayed refund to a new UTC day", async () => {
    const { records } = createMemoryStore();
    let iso = "2026-12-24T23:59:59.999Z";
    const cap = createDailyCap(records, { name: "uploads", limit: 1, now: () => new Date(iso) });
    const yesterday = await cap.take();
    iso = "2026-12-25T00:00:00.000Z";
    expect((await cap.take()).ok).toBe(true);
    await cap.giveBack(yesterday.day);
    expect((await cap.take()).ok).toBe(false);
  });

  it("giveBack returns one take and never goes below zero", async () => {
    const { records } = createMemoryStore();
    const cap = createDailyCap(records, { name: "uploads", limit: 2, now: day("2026-12-24T12:00:00Z") });
    const today = "2026-12-24";
    await cap.giveBack(today);
    await cap.giveBack(today);
    expect(await cap.take()).toEqual({ ok: true, left: 1, day: today });
    expect(await cap.take()).toEqual({ ok: true, left: 0, day: today });
    expect((await cap.take()).ok).toBe(false);
    await cap.giveBack(today);
    expect(await cap.take()).toEqual({ ok: true, left: 0, day: today });
    await Promise.all([cap.giveBack(today), cap.giveBack(today), cap.giveBack(today), cap.giveBack(today)]);
    expect(await cap.take()).toEqual({ ok: true, left: 1, day: today });
  });

  it("rejects bad names and limits, and refuses a damaged record", async () => {
    const { records } = createMemoryStore();
    expect(() => createDailyCap(records, { name: "../x", limit: 1 })).toThrow();
    expect(() => createDailyCap(records, { name: "ok", limit: -1 })).toThrow();
    await records.write("daily-caps", "broken", { day: "2026-12-24", used: "lots" });
    await expect(createDailyCap(records, { name: "broken", limit: 5 }).take()).rejects.toThrow();
  });
});
