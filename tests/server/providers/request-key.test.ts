import { describe, expect, it } from "vitest";
import { requestKey } from "@/server/providers/request-key";
import { sha256Hex } from "@/server/store/memory-store";
import { makeRequest } from "./live-harness";

describe("requestKey", () => {
  it("is the sha256 of the stable v1 JSON array", () => {
    const request = makeRequest();
    const text = JSON.stringify(["v1", request.person.hash, request.garmentImage.hash, request.title, request.repeat]);
    expect(requestKey(request)).toBe(sha256Hex(new TextEncoder().encode(text)));
    expect(requestKey(request)).toMatch(/^[a-f0-9]{64}$/);
  });

  it("does not depend on person id, garment id or purpose", () => {
    const other = makeRequest({ personId: "m4", garment: { kind: "product", id: "fern-print-top" }, purpose: "products" });
    expect(requestKey(other)).toBe(requestKey(makeRequest()));
  });

  it("changes with the repeat, the title and either photo", () => {
    const base = requestKey(makeRequest());
    const person = { ...makeRequest().person, hash: "c".repeat(64) };
    const garmentImage = { ...makeRequest().garmentImage, hash: "d".repeat(64) };
    const keys = [makeRequest({ repeat: 2 }), makeRequest({ title: "Other" }), makeRequest({ person }), makeRequest({ garmentImage })].map(requestKey);
    expect(new Set([base, ...keys]).size).toBe(5);
  });
});
