import { describe, expect, it } from "vitest";
import type { ImageInput } from "@/server/contracts";
import { requestKey, type RoundedRequest } from "@/server/providers/request-key";
import { sha256Hex } from "@/server/store/memory-store";

// Fixed hashes, so the expected key below never depends on the sample pictures.
const person: ImageInput = { bytes: new Uint8Array([1]), mime: "image/jpeg", hash: "a".repeat(64) };
const garmentImage: ImageInput = { bytes: new Uint8Array([2]), mime: "image/png", hash: "b".repeat(64) };
const request = (change: Partial<RoundedRequest> = {}): RoundedRequest => ({
  personId: "p1",
  garment: { kind: "test-shirt", id: "blocks" },
  repeat: 1,
  person,
  garmentImage,
  title: "Test shirt",
  purpose: "demo",
  ...change,
});

/** Worked out with the requestKey from before rounds existed. Every saved ledger entry and replay pack uses keys like this. */
const ROUND_ONE_KEY = "e34ee9889d874dee1fe29e1d637aedc7b8dc54fe4224127ff6b927b2d0675e1c";

describe("requestKey with a round", () => {
  it("gives exactly the old key without a round and in round 1", () => {
    expect(requestKey(request())).toBe(ROUND_ONE_KEY);
    expect(requestKey(request({ round: 1 }))).toBe(ROUND_ONE_KEY);
  });

  it("adds the round to the hashed list from round 2 on", () => {
    const text = JSON.stringify(["v1", "a".repeat(64), "b".repeat(64), "Test shirt", 1, 2]);
    expect(requestKey(request({ round: 2 }))).toBe(sha256Hex(new TextEncoder().encode(text)));
  });

  it("gives every round its own key, and keeps repeats apart inside a round", () => {
    const keys = [request(), request({ round: 2 }), request({ round: 3 }), request({ round: 2, repeat: 2 }), request({ repeat: 2 })].map(requestKey);
    expect(new Set(keys).size).toBe(5);
  });

  it("refuses a round that is not a whole number of 1 or more", () => {
    for (const round of [0, -1, 1.5, Number.NaN]) expect(() => requestKey(request({ round }))).toThrow(RangeError);
  });
});
