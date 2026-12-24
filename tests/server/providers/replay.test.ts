import { describe, expect, it } from "vitest";
import type { ContentHash } from "@/core/domain";
import { createReplayProvider, ReplayEntrySchema, type ReplayEntry } from "@/server/providers/replay";
import { requestKey } from "@/server/providers/request-key";
import { createMemoryStore } from "@/server/store/memory-store";
import { SAMPLE_PNG } from "../../support/clothsy-simulator";
import { failureOf, makeRequest, successOf } from "./live-harness";

const MISSING = "We have no saved result for this pair.";

async function setUp(saved: boolean) {
  const { blobs } = createMemoryStore();
  const image = await blobs.put(SAMPLE_PNG, "image/png");
  const entry: ReplayEntry = { tryOnId: "tryon_live_7", capturedAt: "2026-12-20T10:00:00.000Z", latencyMs: 8_400, image };
  const asked: ContentHash[] = [];
  const provider = createReplayProvider({
    blobs,
    find: async (key) => {
      asked.push(key);
      return saved ? entry : null;
    },
  });
  return { provider, entry, asked, blobs };
}

describe("replay provider", () => {
  it("finishes at once with the saved bytes and a replay source", async () => {
    const { provider, entry, asked } = await setUp(true);
    expect(provider.mode).toBe("replay");
    const outcome = successOf(await provider.start(makeRequest()));
    expect(outcome.bytes).toEqual(SAMPLE_PNG);
    expect(outcome.mime).toBe("image/png");
    expect(outcome.source).toEqual({ mode: "replay", tryOnId: entry.tryOnId, capturedAt: entry.capturedAt });
    expect(outcome.latencyMs).toBe(entry.latencyMs);
    expect(asked).toEqual([requestKey(makeRequest())]);
  });

  it("fails with not-configured when there is no entry, and check() says the same", async () => {
    const { provider } = await setUp(false);
    expect(failureOf(await provider.start(makeRequest()))).toEqual({ kind: "not-configured", message: MISSING, retryable: false, creditSpent: false });
    expect(failureOf(await provider.check("anything"))).toMatchObject({ kind: "not-configured", message: MISSING });
  });

  it("fails the same way when the saved image is gone", async () => {
    const { provider, entry, blobs } = await setUp(true);
    await blobs.delete(entry.image);
    expect(failureOf(await provider.start(makeRequest()))).toMatchObject({ kind: "not-configured", message: MISSING });
  });

  it("gives the same bytes every time", async () => {
    const { provider } = await setUp(true);
    const a = successOf(await provider.start(makeRequest()));
    const b = successOf(await provider.start(makeRequest()));
    expect(b.bytes).toEqual(a.bytes);
  });

  it("exports a schema that refuses a broken entry", () => {
    expect(ReplayEntrySchema.safeParse({ tryOnId: "t", capturedAt: "yesterday", latencyMs: 1, image: "x" }).success).toBe(false);
  });
});
