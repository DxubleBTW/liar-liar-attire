/** Settings read by the composition root. */
import { DEFAULT_BASE_URL } from "clothsy-ai";
import { afterEach, describe, expect, it, vi } from "vitest";
import { createApp, resultHostsOf } from "@/server/app";
import { createMemoryStore } from "@/server/store/memory-store";

const DEFAULT_HOST = new URL(DEFAULT_BASE_URL).hostname;
const ON = { LIVE_TRYON_ENABLED: "yes", CLOTHSY_API_KEY: "clothsy_test_not_a_real_key", LIVE_CREDIT_BUDGET: "100" } as const;

afterEach(() => {
  vi.restoreAllMocks();
});

describe("a store that forgets by itself", () => {
  // Two copies of the app could pay twice for one try-on there.
  it("keeps live try-ons off whatever the settings say", async () => {
    const store = createMemoryStore();
    expect(createApp({ store, env: ON }).tries.available).toBe(true);
    expect(createApp({ store: { ...store, keepsForHours: 24 }, env: ON }).tries.available).toBe(false);
  });
});

describe("CLOTHSY_RESULT_HOSTS", () => {
  it("is optional: without it results come from the API's own host only", () => {
    const warn = vi.fn();
    expect(resultHostsOf(undefined, warn)).toEqual([DEFAULT_HOST]);
    expect(resultHostsOf("  ", warn)).toEqual([DEFAULT_HOST]);
    expect(warn).not.toHaveBeenCalled();
  });

  it("adds host names to the default host, lower-cased, trimmed and once each", () => {
    const warn = vi.fn();
    expect(resultHostsOf(` cdn.example.com ,Results.Example.NET,,cdn.example.com,${DEFAULT_HOST.toUpperCase()}`, warn)).toEqual([
      DEFAULT_HOST,
      "cdn.example.com",
      "results.example.net",
    ]);
    expect(warn).not.toHaveBeenCalled();
  });

  it("ignores entries that are not plain host names, with one warning that names the setting and no value", () => {
    const warn = vi.fn();
    const bad = [
      "http://plain.example.com",
      "https://scheme.example.com",
      "cdn.example.com/path",
      "port.example.com:8443",
      "203.0.113.9",
      "[2001:db8::1]",
      "localhost",
      "*.wild.example.com",
      "under_score.example.com",
      "-dash.example.com",
      "double..dot.example.com",
      "trailing.example.com.",
    ];
    expect(resultHostsOf([...bad, "ok.example.com"].join(","), warn)).toEqual([DEFAULT_HOST, "ok.example.com"]);
    expect(warn).toHaveBeenCalledTimes(1);
    const message = String(warn.mock.calls[0]?.[0]);
    expect(message).toContain("CLOTHSY_RESULT_HOSTS");
    for (const value of bad) expect(message).not.toContain(value);
    expect(message).not.toContain("example");
  });

  it("is read when live try-ons are on, warning through console.warn", () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => undefined);
    createApp({ store: createMemoryStore(), env: { ...ON, CLOTHSY_RESULT_HOSTS: "http://secret-host.example,cdn.example.com" } });
    expect(warn).toHaveBeenCalledTimes(1);
    expect(JSON.stringify(warn.mock.calls)).toContain("CLOTHSY_RESULT_HOSTS");
    expect(JSON.stringify(warn.mock.calls)).not.toContain("secret-host");
  });
});
