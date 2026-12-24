/**
 * Live try-ons for shoppers through the routes, paid through the real live provider and ledger against the local
 * Clothsy simulator, so the private pictures and the credit ledger are checked together. Never the real host.
 */
import { Clothsy } from "clothsy-ai";
import sharp from "sharp";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { createApp, type App } from "@/server/app";
import { idempotencyKey, type CreditLedger } from "@/server/contracts";
import { prepareUpload } from "@/server/images/prepare";
import { createLedger } from "@/server/ledger";
import { createPrivateBlobs } from "@/server/live-tries";
import { createLiveProvider } from "@/server/providers/live";
import { deleteLiveTry, getLiveTry, postLive } from "@/server/routes/live";
import { createMemoryStore, sha256Hex } from "@/server/store/memory-store";
import { LiveTrySchema, type LiveTry } from "@/shared/api";
import { startClothsySimulator, type ClothsySimulator } from "../support/clothsy-simulator";
import { requestsTo, testFetch } from "../server/providers/live-harness";

const HOST = "localhost:3000";
const ON = { LIVE_TRYON_ENABLED: "yes", CLOTHSY_API_KEY: "clothsy_test_simulator_only", LIVE_CREDIT_BUDGET: "100" } as const;
const START = Date.parse("2026-12-24T12:00:00.000Z");

async function jpeg(width: number, height: number, color: { r: number; g: number; b: number }): Promise<Uint8Array<ArrayBuffer>> {
  return new Uint8Array(await sharp({ create: { width, height, channels: 3, background: color } }).jpeg().toBuffer());
}

let sim: ClothsySimulator;
let result: Uint8Array<ArrayBuffer>;
beforeEach(async () => {
  result = await jpeg(300, 400, { r: 15, g: 91, b: 94 });
  sim = await startClothsySimulator({ resultImage: { bytes: result, mime: "image/jpeg" } });
});
afterEach(async () => {
  await sim.close();
});

function makeLiveApp(): { app: App; ledger: CreditLedger } {
  const store = createMemoryStore();
  const now = (): Date => new Date(START);
  const ledger = createLedger(store.records, { budget: 100, now });
  const liveProvider = createLiveProvider({
    client: new Clothsy({ apiKey: sim.apiKey, baseUrl: sim.baseUrl, maxRetries: 0 }),
    ledger,
    blobs: createPrivateBlobs(store, ledger).blobs,
    resultHosts: ["127.0.0.1"],
    now,
    fetchResult: testFetch,
  });
  return { app: createApp({ store, env: ON, now, liveProvider }), ledger };
}

const request = (path: string, init: { method?: string; body?: BodyInit; headers?: Record<string, string> } = {}): Request => {
  const { headers = {}, ...rest } = init;
  return new Request(`http://${HOST}${path}`, { ...rest, headers: { host: HOST, ...headers } });
};
const params = <P>(value: P): Promise<P> => Promise.resolve(value);

/** Posts the form as bytes, as a browser does. See the note on send() in live.test.ts. */
async function started(app: App, photo: Uint8Array<ArrayBuffer>): Promise<LiveTry> {
  const body = new FormData();
  body.set("photo", new File([photo], "me.jpg", { type: "image/jpeg" }));
  body.set("productId", "halfmoon-logo-tee");
  body.set("adult", "yes");
  body.set("consent", "yes");
  const encoded = new Response(body);
  const type = encoded.headers.get("content-type") ?? "";
  const bytes = new Uint8Array(await encoded.arrayBuffer());
  const res = await postLive(app)(request("/api/live", { method: "POST", body: bytes, headers: { "content-type": type } }));
  expect(res.status).toBe(201);
  return LiveTrySchema.parse(await res.json());
}

async function readUntilDone(app: App, id: string): Promise<Extract<LiveTry["state"], { status: "done" }>> {
  for (let i = 0; i < 5; i++) {
    const res = await getLiveTry(app)(request(`/api/live/${id}`), params({ id }));
    expect(res.status).toBe(200);
    const tried = LiveTrySchema.parse(await res.json());
    if (tried.state.status === "done") return tried.state;
    if (tried.state.status === "failed") throw new Error(`Live try failed: ${JSON.stringify(tried.state.failure)}`);
  }
  throw new Error(`Live try ${id} did not finish.`);
}

describe("deleting a shopper's live try", () => {
  it("really deletes the photo and result, and the same request later buys a new attempt instead of failing as lost", async () => {
    const { app, ledger } = makeLiveApp();
    const photo = await jpeg(300, 400, { r: 120, g: 140, b: 160 });
    const photoHash = (await prepareUpload(photo)).hash;
    const resultHash = sha256Hex(result);

    const first = await started(app, photo);
    const done = await readUntilDone(app, first.id);
    if (done.source.mode !== "live") throw new Error("Expected a live source.");
    const entry = await ledger.findByTryOn(done.source.tryOnId);
    expect(entry).toMatchObject({ state: "spent", attempt: 1, result: { image: resultHash } });
    if (!entry) return;
    expect(await app.store.blobs.get(photoHash)).not.toBeNull();
    expect(await app.store.blobs.get(resultHash)).not.toBeNull();

    const res = await deleteLiveTry(app)(request(`/api/live/${first.id}`, { method: "DELETE" }), params({ id: first.id }));
    expect(res.status).toBe(204);
    // The privacy promise wins over reuse: both pictures are gone although the ledger pointed at the result.
    expect(await app.store.blobs.get(photoHash)).toBeNull();
    expect(await app.store.blobs.get(resultHash)).toBeNull();
    expect(await ledger.find(entry.key)).toMatchObject({ state: "discarded", attempt: 1, result: null });

    const second = await started(app, photo);
    expect(second.state).toEqual({ status: "running" });
    expect(await ledger.find(entry.key)).toMatchObject({ state: "reserved", attempt: 2 });
    expect((await readUntilDone(app, second.id)).image).toBe(`/api/live/${second.id}/image`);
    expect(requestsTo(sim, "/tryons").map((r) => r.idempotencyKey)).toEqual([idempotencyKey(entry.key, 1), idempotencyKey(entry.key, 2)]);
    expect(sim.credits).toBe(98);
    expect((await ledger.summary()).used).toBe(2);
  });
});
