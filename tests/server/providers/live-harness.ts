/**
 * Shared set-up for live provider tests: the real clothsy-ai SDK pointed at the local simulator,
 * a memory store, a ledger and one test clock for both the ledger and the provider.
 */
import { Clothsy, type ClothsyOptions } from "clothsy-ai";
import { expect } from "vitest";
import type { Failure } from "@/core/domain";
import { CLOTHSY_ERRORS } from "@/server/clothsy/contract";
import type { BlobStore, CreditLedger, ImageInput, TryOnOutcome, TryOnProgress, TryOnProvider, TryOnRequest } from "@/server/contracts";
import { createLedger } from "@/server/ledger";
import { fetchImage } from "@/server/net/safe-fetch";
import { createLiveProvider } from "@/server/providers/live";
import { createMemoryStore, sha256Hex, type Store } from "@/server/store/memory-store";
import { SAMPLE_JPEG, SAMPLE_PNG, SIMULATOR_API_KEY, type ClothsySimulator } from "../../support/clothsy-simulator";

export const START = Date.UTC(2026, 11, 24, 12, 0, 0);
export const HOUR = 3_600_000;

const person: ImageInput = { bytes: SAMPLE_JPEG, mime: "image/jpeg", hash: sha256Hex(SAMPLE_JPEG) };
const garmentImage: ImageInput = { bytes: SAMPLE_PNG, mime: "image/png", hash: sha256Hex(SAMPLE_PNG) };

export const makeRequest = (change: Partial<TryOnRequest> = {}): TryOnRequest => ({
  personId: "m1",
  garment: { kind: "test-shirt", id: "blocks" },
  repeat: 1,
  person,
  garmentImage,
  title: "Test shirt",
  purpose: "demo",
  ...change,
});

/** Lets result downloads reach the simulator's http://127.0.0.1 port. Everything else stays as in production. */
export const testFetch: typeof fetchImage = (url, options, resolve) => fetchImage(url, { ...options, allowInsecureForTests: true }, resolve);

export interface Harness {
  provider: TryOnProvider;
  ledger: CreditLedger;
  blobs: BlobStore;
  clock: { at: number };
}

export function makeHarness(
  sim: ClothsySimulator,
  options: { budget?: number; client?: ClothsyOptions; fetchResult?: typeof fetchImage; store?: Store } = {},
): Harness {
  const clock = { at: START };
  const now = (): Date => new Date(clock.at);
  // A shared store stands for a second worker or process on the same data.
  const store = options.store ?? createMemoryStore();
  const ledger = createLedger(store.records, { budget: options.budget ?? 100, now });
  // No SDK retries: each test decides exactly which request fails, and nothing sleeps.
  const client = new Clothsy({ apiKey: sim.apiKey, baseUrl: sim.baseUrl, maxRetries: 0, ...options.client });
  const provider = createLiveProvider({
    client,
    ledger,
    blobs: store.blobs,
    resultHosts: ["127.0.0.1"],
    now,
    fetchResult: options.fetchResult ?? testFetch,
  });
  return { provider, ledger, blobs: store.blobs, clock };
}

export const requestsTo = (sim: ClothsySimulator, path: string, method = "POST") =>
  sim.requests.filter((r) => r.method === method && r.path === `/api/v1${path}`);

export function ticketOf(progress: TryOnProgress): string {
  if (progress.status !== "pending") throw new Error(`Expected pending, got ${JSON.stringify(progress)}`);
  return progress.ticket;
}

export function outcomeOf(progress: TryOnProgress): TryOnOutcome {
  if (progress.status !== "finished") throw new Error(`Expected finished, got pending ${progress.ticket}`);
  return progress.outcome;
}

export function successOf(progress: TryOnProgress): Extract<TryOnOutcome, { status: "success" }> {
  const outcome = outcomeOf(progress);
  if (outcome.status !== "success") throw new Error(`Expected success, got ${JSON.stringify(outcome.failure)}`);
  return outcome;
}

/** Plain text for a shop worker: no key, no address, no stack trace, no server wording, one or two sentences. */
export function expectSafeMessage(message: string): void {
  expect(message).not.toContain(SIMULATOR_API_KEY);
  expect(message.toLowerCase()).not.toContain("http");
  expect(message).not.toMatch(/\n\s*at\s|\.[cm]?[jt]sx?:\d+/);
  // Raw server wording: the simulator's failure text and every error body Clothsy documents.
  expect(message).not.toContain("Simulator:");
  for (const info of Object.values(CLOTHSY_ERRORS)) expect(message).not.toContain(info.meaning);
  const sentences = message.match(/[.!?](?=\s|$)/g) ?? [];
  expect(sentences.length).toBeGreaterThanOrEqual(1);
  expect(sentences.length).toBeLessThanOrEqual(2);
}

export function failureOf(progress: TryOnProgress): Failure {
  const outcome = outcomeOf(progress);
  if (outcome.status !== "failed") throw new Error("Expected a failure, got a success.");
  expectSafeMessage(outcome.failure.message);
  return outcome.failure;
}

/** Calls check() until the try-on finishes. The simulator finishes on its second poll by default. */
export async function checkUntilDone(provider: TryOnProvider, ticket: string, maxChecks = 5): Promise<TryOnProgress> {
  for (let i = 0; i < maxChecks; i++) {
    const progress = await provider.check(ticket);
    if (progress.status === "finished") return progress;
  }
  throw new Error(`Try-on ${ticket} still pending after ${maxChecks} checks.`);
}
