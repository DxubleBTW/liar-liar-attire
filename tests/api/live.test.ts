/**
 * Live try-ons for shoppers, through the route functions on a memory store with a fake paid provider.
 * Nothing here talks to Clothsy.
 */
import sharp from "sharp";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { Source } from "@/core/domain";
import { createApp, type App } from "@/server/app";
import type { TryOnProgress, TryOnProvider, TryOnRequest } from "@/server/contracts";
import { MESSAGES } from "@/server/http";
import { prepareUpload } from "@/server/images/prepare";
import { createLedger } from "@/server/ledger";
import { createPrivateBlobs } from "@/server/live-tries";
import { createLiveProvider } from "@/server/providers/live";
import { FAILURES } from "@/server/providers/live-failures";
import { finished, pending, waiting } from "@/server/providers/progress";
import { getImage } from "@/server/routes/pictures";
import { deleteLiveTry, getLiveImage, getLiveStatus, getLiveTry, postLive } from "@/server/routes/live";
import { createMemoryStore, sha256Hex } from "@/server/store/memory-store";
import { ApiErrorSchema, LiveStatusSchema, LiveTrySchema, type LiveTry } from "@/shared/api";
import { fakeClock, fakeClothsy, FAKE_KEY } from "../cli/fakes";

const HOST = "localhost:3000";
const KEY = "clothsy_live_SECRET-test-key-9f8e7d";
const ON = { LIVE_TRYON_ENABLED: "yes", CLOTHSY_API_KEY: KEY, LIVE_CREDIT_BUDGET: "100" } as const;
const START = Date.parse("2026-12-24T12:00:00.000Z");
const SOURCE: Source = { mode: "live", tryOnId: "tryon_fake_1", capturedAt: "2026-12-24T12:00:05.000Z" };

async function jpeg(width: number, height: number, color = { r: 120, g: 140, b: 160 }): Promise<Uint8Array<ArrayBuffer>> {
  return new Uint8Array(await sharp({ create: { width, height, channels: 3, background: color } }).jpeg().toBuffer());
}

interface Fake extends TryOnProvider {
  readonly starts: TryOnRequest[];
  readonly checks: string[];
}

function fakeLive(behaviour: { start?: (r: TryOnRequest) => Promise<TryOnProgress>; check?: (ticket: string) => Promise<TryOnProgress> } = {}): Fake {
  const starts: TryOnRequest[] = [];
  const checks: string[] = [];
  return {
    mode: "live",
    starts,
    checks,
    async start(request) {
      starts.push(request);
      return behaviour.start ? behaviour.start(request) : pending("tryon_fake_1");
    },
    async check(ticket) {
      checks.push(ticket);
      return behaviour.check ? behaviour.check(ticket) : pending(ticket);
    },
  };
}

const succeedWith = (bytes: Uint8Array) => async (): Promise<TryOnProgress> => finished({ status: "success", bytes, mime: "image/jpeg", source: SOURCE, latencyMs: 4_000 });

function makeApp(provider: TryOnProvider | null, env: Record<string, string> = ON, clock = { at: START }): App {
  return createApp({ store: createMemoryStore(), env, now: () => new Date(clock.at), liveProvider: provider });
}

async function form(fields: { photo?: Uint8Array<ArrayBuffer> | null; productId?: string; adult?: string; consent?: string } = {}): Promise<FormData> {
  const body = new FormData();
  const photo = fields.photo === undefined ? await jpeg(300, 400) : fields.photo;
  if (photo) body.set("photo", new File([photo], "me.jpg", { type: "image/jpeg" }));
  body.set("productId", fields.productId ?? "halfmoon-logo-tee");
  if (fields.adult !== "") body.set("adult", fields.adult ?? "yes");
  if (fields.consent !== "") body.set("consent", fields.consent ?? "yes");
  return body;
}

const request = (path: string, init: { method?: string; body?: BodyInit; headers?: Record<string, string> } = {}): Request => {
  const { headers = {}, ...rest } = init;
  return new Request(`http://${HOST}${path}`, { ...rest, headers: { host: HOST, ...headers } });
};
/**
 * Sends the form as bytes, as a browser does. A FormData body would be streamed by undici, which keeps writing
 * into the stream after readLimited cancels it and raises an unhandled rejection that a real request never has.
 */
const send = async (app: App, body: FormData | Promise<FormData>, headers: Record<string, string> = {}): Promise<Response> => {
  const encoded = new Response(await body);
  const type = encoded.headers.get("content-type") ?? "";
  const bytes = new Uint8Array(await encoded.arrayBuffer());
  return postLive(app)(request("/api/live", { method: "POST", body: bytes, headers: { "content-type": type, ...headers } }));
};
const params = <P>(value: P): Promise<P> => Promise.resolve(value);

async function started(app: App, body: FormData | Promise<FormData> = form()): Promise<LiveTry> {
  const res = await send(app, body);
  expect(res.status).toBe(201);
  return LiveTrySchema.parse(await res.json());
}
const read = (app: App, id: string): Promise<Response> => getLiveTry(app)(request(`/api/live/${id}`), params({ id }));
const status = async (app: App) => LiveStatusSchema.parse(await (await getLiveStatus(app)()).json());
const errorOf = async (res: Response) => ApiErrorSchema.parse(await res.json()).error;

function deferred<T>() {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((done) => { resolve = done; });
  return { promise, resolve };
}

afterEach(() => {
  vi.restoreAllMocks();
});

describe("live switch", () => {
  it("is off by default and starts nothing", async () => {
    const provider = fakeLive();
    for (const env of [{}, { ...ON, LIVE_TRYON_ENABLED: "true" }, { ...ON, CLOTHSY_API_KEY: "" }, { ...ON, CLOTHSY_API_KEY: "   " }, { ...ON, LIVE_CREDIT_BUDGET: "lots" }]) {
      const app = makeApp(provider, env);
      expect(await status(app)).toEqual({ available: false, reason: "Live try-ons are turned off here.", leftToday: 0 });
      const res = await send(app, form());
      expect(res.status).toBe(503);
      expect((await errorOf(res)).code).toBe("live-off");
    }
    expect(provider.starts).toEqual([]);
  });

  it("is on with the switch, a key and a budget, and never mentions the key", async () => {
    const res = await getLiveStatus(makeApp(fakeLive()))();
    const text = await res.text();
    expect(LiveStatusSchema.parse(JSON.parse(text))).toEqual({ available: true, reason: "Live try-ons are on.", leftToday: 10 });
    expect(text).not.toContain(KEY);
  });
});

describe("starting a live try-on", () => {
  it.each([
    ["no adult box", { adult: "" }],
    ["no consent box", { consent: "" }],
    ["consent that is not exactly yes", { consent: "Yes" }],
    ["adult that is not exactly yes", { adult: "true" }],
  ])("asks for consent with %s, and gives the day's allowance back", async (_what, fields) => {
    const provider = fakeLive();
    const app = makeApp(provider);
    const res = await send(app, form(fields));
    expect(res.status).toBe(400);
    expect((await errorOf(res)).code).toBe("consent-needed");
    expect(provider.starts).toEqual([]);
    expect((await status(app)).leftToday).toBe(10);
  });

  it("refuses a product that is not in the shop", async () => {
    const provider = fakeLive();
    const res = await send(makeApp(provider), form({ productId: "https://example.com/shirt.jpg" }));
    expect(res.status).toBe(400);
    expect((await errorOf(res)).code).toBe("bad-request");
    expect(provider.starts).toEqual([]);
  });

  it("refuses a damaged photo, a missing photo and a non-image", async () => {
    const provider = fakeLive();
    const app = makeApp(provider);
    const corrupt = new Uint8Array(4096);
    corrupt.set([0xff, 0xd8, 0xff, 0xe0]);
    const damaged = await send(app, form({ photo: corrupt }));
    expect(damaged.status).toBe(400);
    expect(await errorOf(damaged)).toEqual({ code: "bad-image", message: "That photo looks damaged or incomplete. Please try another one." });
    expect((await send(app, form({ photo: new TextEncoder().encode("<svg/>") }))).status).toBe(400);
    expect((await send(app, form({ photo: null }))).status).toBe(400);
    expect(provider.starts).toEqual([]);
    expect(await app.store.records.list("live-tries")).toEqual([]);
  });

  it("refuses a photo over the upload limit with 413", async () => {
    const provider = fakeLive();
    const res = await send(makeApp(provider), form({ photo: new Uint8Array(13 * 1024 * 1024) }));
    expect(res.status).toBe(413);
    expect((await errorOf(res)).code).toBe("too-large");
    expect(provider.starts).toEqual([]);
  });

  it("refuses a request from another site's page", async () => {
    const provider = fakeLive();
    const res = await send(makeApp(provider), form(), { origin: "https://evil.example" });
    expect(res.status).toBe(403);
    expect(provider.starts).toEqual([]);
  });

  it("stores the photo without its GPS data and sends a product drawing, never a URL", async () => {
    const original = new Uint8Array(
      await sharp({ create: { width: 300, height: 400, channels: 3, background: { r: 90, g: 110, b: 130 } } })
        .jpeg()
        .withExif({ IFD3: { GPSLatitudeRef: "N", GPSMapDatum: "LLA-GPS-DATUM" } })
        .toBuffer(),
    );
    expect((await sharp(original).metadata()).exif?.includes("LLA-GPS-DATUM")).toBe(true);
    const provider = fakeLive();
    const app = makeApp(provider);
    await started(app, form({ photo: original }));

    const prepared = await prepareUpload(original);
    const stored = await app.store.blobs.get(prepared.hash);
    expect(stored).not.toBeNull();
    expect((await sharp(stored!.bytes).metadata()).exif).toBeUndefined();
    expect(Buffer.from(stored!.bytes).includes("LLA-GPS-DATUM")).toBe(false);
    expect(await app.store.blobs.get(sha256Hex(original))).toBeNull();

    const [sent] = provider.starts;
    expect(sent?.person.hash).toBe(prepared.hash);
    expect(sent?.garment).toEqual({ kind: "product", id: "halfmoon-logo-tee" });
    expect(sent?.garmentImage.mime).toBe("image/png");
    expect(sent?.purpose).toBe("reserve");
  });
});

describe("a live try-on from start to done", () => {
  it("keeps a paid ticket across a temporary failure and collects it on the next read", async () => {
    const result = await jpeg(300, 400);
    const provider = fakeLive({ check: async (ticket) => provider.checks.length === 1
      ? waiting(FAILURES.serviceDown, ticket)
      : succeedWith(result)() });
    const app = makeApp(provider);
    const { id } = await started(app);
    expect((await app.tries.get(id))?.state.status).toBe("running");
    expect((await app.tries.get(id))?.state.status).toBe("done");
    expect(provider.checks).toEqual(["tryon_fake_1", "tryon_fake_1"]);
    expect(provider.starts).toHaveLength(1);
  });

  it("stops temporary failures 30 minutes from the original start", async () => {
    const clock = { at: START };
    const provider = fakeLive({ check: async (ticket) => waiting(FAILURES.timeout, ticket) });
    const app = makeApp(provider, ON, clock);
    const { id } = await started(app);
    clock.at += 30 * 60_000 - 1;
    expect((await app.tries.get(id))?.state.status).toBe("running");
    clock.at++;
    expect((await app.tries.get(id))?.state).toMatchObject({ status: "failed", failure: { kind: "timeout", creditSpent: true } });
    await app.tries.get(id);
    expect(provider.checks).toHaveLength(2);
  });

  it("deletes a result that finishes while the photo is being released", async () => {
    const result = await jpeg(300, 400, { r: 3, g: 4, b: 5 });
    const poll = deferred<TryOnProgress>();
    const checking = deferred<void>();
    const provider = fakeLive({ check: async () => { checking.resolve(); return poll.promise; } });
    const app = makeApp(provider);
    const { id } = await started(app);
    const photo = provider.starts[0]!.person.hash;
    const deleting = deferred<void>();
    const resume = deferred<void>();
    const drop = app.store.blobs.delete;
    app.store.blobs.delete = async (hash) => {
      if (hash === photo) { deleting.resolve(); await resume.promise; }
      await drop(hash);
    };
    const reading = app.tries.get(id);
    await checking.promise;
    const removal = app.tries.remove(id);
    await deleting.promise;
    poll.resolve(await succeedWith(result)());
    const late = await reading;
    resume.resolve();
    await removal;
    await app.tries.sweep();
    expect(late).toBeNull();
    expect(await app.tries.get(id)).toBeNull();
    expect(await app.store.blobs.get(photo)).toBeNull();
    expect(await app.store.blobs.get(sha256Hex(result))).toBeNull();
  });

  it("ignores a pending response that arrives after another poll has completed", async () => {
    const result = await jpeg(300, 400, { r: 12, g: 13, b: 14 });
    const slow = deferred<TryOnProgress>();
    const checking = deferred<void>();
    const provider = fakeLive({ check: async () => {
      if (provider.checks.length === 1) { checking.resolve(); return slow.promise; }
      return succeedWith(result)();
    } });
    const app = makeApp(provider);
    const { id } = await started(app);
    const reading = app.tries.get(id);
    await checking.promise;
    expect((await app.tries.get(id))?.state.status).toBe("done");
    slow.resolve(pending("tryon_fake_1"));
    expect((await reading)?.state.status).toBe("done");
    await app.tries.remove(id);
    expect(await app.store.blobs.get(sha256Hex(result))).toBeNull();
  });

  it("hides an interrupted deletion immediately and finishes it on a later sweep", async () => {
    const clock = { at: START };
    const result = await jpeg(300, 400, { r: 36, g: 31, b: 93 });
    const provider = fakeLive({ start: succeedWith(result) });
    const app = makeApp(provider, ON, clock);
    const { id } = await started(app);
    const photo = provider.starts[0]!.person.hash;
    const drop = vi.spyOn(app.store.blobs, "delete").mockRejectedValue(new Error("disk busy"));
    await expect(app.tries.remove(id)).rejects.toThrow("disk busy");
    expect((await read(app, id)).status).toBe(404);
    expect((await getLiveImage(app)(request("/x"), params({ id }))).status).toBe(404);
    drop.mockRestore();
    clock.at += 60_000;
    await status(app);
    expect(await app.store.records.read("live-tries", id)).toBeNull();
    expect(await app.store.blobs.get(photo)).toBeNull();
    expect(await app.store.blobs.get(sha256Hex(result))).toBeNull();
  });

  it.each(["status", "get", "image", "delete"])("sweeps unrelated expired tries on %s, once a minute", async (route) => {
    const clock = { at: START };
    const app = makeApp(fakeLive(), ON, clock);
    const old = await started(app);
    clock.at += 25 * 3_600_000;
    const id = "try-" + "a".repeat(24);
    const list = vi.spyOn(app.store.records, "list");
    if (route === "status") await status(app);
    if (route === "get") await read(app, id);
    if (route === "image") await getLiveImage(app)(request("/x"), params({ id }));
    if (route === "delete") await deleteLiveTry(app)(request("/x", { method: "DELETE" }), params({ id }));
    expect(await app.store.records.read("live-tries", old.id)).toBeNull();
    clock.at += 59_999;
    await Promise.all([status(app), read(app, id)]);
    expect(list).toHaveBeenCalledTimes(1);
    clock.at++;
    await Promise.all([status(app), read(app, id)]);
    expect(list).toHaveBeenCalledTimes(2);
  });

  it("polls once per read, measures the result and keeps it private", async () => {
    const result = await jpeg(300, 400, { r: 15, g: 91, b: 94 });
    const provider = fakeLive({ check: succeedWith(result) });
    const app = makeApp(provider);
    const tried = await started(app);
    expect(tried.id).toMatch(/^try-[a-f0-9]{24}$/);
    expect(tried.state).toEqual({ status: "running" });
    expect(Date.parse(tried.deleteAfter) - Date.parse(tried.createdAt)).toBe(24 * 3_600_000);
    expect(provider.checks).toEqual([]);

    const res = await read(app, tried.id);
    expect(provider.checks).toEqual(["tryon_fake_1"]);
    const done = LiveTrySchema.parse(await res.json());
    if (done.state.status !== "done") throw new Error(`Expected done, got ${done.state.status}`);
    expect(done.state.image).toBe(`/api/live/${tried.id}/image`);
    expect(done.state.reading.kind).toBe("product");
    expect(done.state.source).toEqual(SOURCE);

    const image = await getLiveImage(app)(request(done.state.image), params({ id: tried.id }));
    expect(image.status).toBe(200);
    expect(image.headers.get("cache-control")).toBe("private, no-store");
    expect(new Uint8Array(await image.arrayBuffer())).toEqual(result);

    // Both pictures are in the blob store, but the public picture route must not serve either.
    const photoHash = provider.starts[0]!.person.hash;
    for (const hash of [sha256Hex(result), photoHash]) {
      expect(await app.store.blobs.get(hash)).not.toBeNull();
      expect((await getImage(app)(request(`/api/images/${hash}`), params({ hash }))).status).toBe(404);
    }
    // A finished try is not polled again.
    await read(app, tried.id);
    expect(provider.checks).toHaveLength(1);
  });

  it("delete removes the photo, the result and the record", async () => {
    const result = await jpeg(300, 400, { r: 30, g: 30, b: 90 });
    const provider = fakeLive({ start: succeedWith(result) });
    const app = makeApp(provider);
    const tried = await started(app);
    expect(tried.state.status).toBe("done");
    const photoHash = provider.starts[0]!.person.hash;
    expect(await app.store.blobs.get(photoHash)).not.toBeNull();
    expect(await app.store.blobs.get(sha256Hex(result))).not.toBeNull();

    const del = () => deleteLiveTry(app)(request(`/api/live/${tried.id}`, { method: "DELETE" }), params({ id: tried.id }));
    expect((await del()).status).toBe(204);
    expect((await del()).status).toBe(204);
    expect(await app.store.blobs.get(photoHash)).toBeNull();
    expect(await app.store.blobs.get(sha256Hex(result))).toBeNull();
    expect(await app.store.records.list("live-tries")).toEqual([]);
    expect((await read(app, tried.id)).status).toBe(404);
    expect((await getLiveImage(app)(request("/x"), params({ id: tried.id }))).status).toBe(404);
  });

  it("deleting one try keeps a photo another try still uses", async () => {
    const photo = await jpeg(300, 400);
    const app = makeApp(fakeLive());
    const a = await started(app, form({ photo }));
    const b = await started(app, form({ photo }));
    const hash = (await prepareUpload(photo)).hash;
    await deleteLiveTry(app)(request("/x", { method: "DELETE" }), params({ id: a.id }));
    expect(await app.store.blobs.get(hash)).not.toBeNull();
    await deleteLiveTry(app)(request("/x", { method: "DELETE" }), params({ id: b.id }));
    expect(await app.store.blobs.get(hash)).toBeNull();
  });

  it("an expired try is deleted on read and replies 404", async () => {
    const clock = { at: START };
    const result = await jpeg(300, 400, { r: 60, g: 20, b: 70 });
    const provider = fakeLive({ start: succeedWith(result) });
    const app = makeApp(provider, ON, clock);
    const tried = await started(app);
    const photoHash = provider.starts[0]!.person.hash;
    clock.at += 24 * 3_600_000 - 1;
    expect((await read(app, tried.id)).status).toBe(200);
    clock.at += 1;
    const res = await getLiveImage(app)(request("/x"), params({ id: tried.id }));
    expect(res.status).toBe(404);
    expect((await errorOf(res)).code).toBe("not-found");
    expect(await app.store.records.list("live-tries")).toEqual([]);
    expect(await app.store.blobs.get(photoHash)).toBeNull();
    expect(await app.store.blobs.get(sha256Hex(result))).toBeNull();
    expect((await read(app, tried.id)).status).toBe(404);
  });

  it("a new try clears out expired ones nobody read", async () => {
    const clock = { at: START };
    const app = makeApp(fakeLive(), ON, clock);
    const old = await started(app, form({ photo: await jpeg(300, 400, { r: 1, g: 2, b: 3 }) }));
    clock.at += 25 * 3_600_000;
    const fresh = await started(app);
    expect(await app.store.records.list("live-tries")).toEqual([fresh.id]);
    expect(old.id).not.toBe(fresh.id);
  });

  it.each(["try-123", "try-" + "A".repeat(24), "../x"])("refuses the try id %j with 400", async (id) => {
    const app = makeApp(fakeLive());
    expect((await read(app, id)).status).toBe(400);
    expect((await deleteLiveTry(app)(request("/x", { method: "DELETE" }), params({ id }))).status).toBe(400);
  });
});

describe("live limits", () => {
  it("retains a daily take if the paid create succeeded but attaching its ticket failed", async () => {
    vi.spyOn(console, "error").mockImplementation(() => undefined);
    const store = createMemoryStore();
    const clock = fakeClock();
    const fake = fakeClothsy(clock);
    const ledger = createLedger(store.records, { budget: 1, now: clock.now });
    vi.spyOn(ledger, "attachTryOn").mockRejectedValueOnce(new Error("write failed"));
    const liveProvider = createLiveProvider({
      ...fake.wiring, client: fake.wiring.makeClient(FAKE_KEY), ledger,
      blobs: createPrivateBlobs(store, ledger).blobs, now: clock.now,
    });
    const app = createApp({ store, env: ON, now: clock.now, liveProvider });
    const res = await send(app, form());
    expect(res.status).toBe(500);
    expect(fake.charged).toBe(1);
    expect((await status(app)).leftToday).toBe(9);
    expect((await errorOf(res)).message).toBe("Something went wrong on our side.");
  });

  it("does not refund a late uncharged failure against tomorrow's allowance", async () => {
    const clock = { at: START };
    const app = makeApp(fakeLive({ start: async () => {
      clock.at += 24 * 3_600_000;
      await app.limits.liveDaily.take();
      return finished({ status: "failed", failure: { ...FAILURES.budgetBlocked, creditSpent: false } });
    } }), ON, clock);
    await started(app);
    expect((await status(app)).leftToday).toBe(9);
  });

  it("allows 3 per client per day, telling clients apart only behind a trusted proxy", async () => {
    const app = makeApp(fakeLive(), { ...ON, TRUST_PROXY: "yes" });
    const from = (ip: string) => ({ "x-forwarded-for": `${ip}, 10.0.0.1` });
    for (let i = 0; i < 3; i++) expect((await send(app, form(), from("203.0.113.5"))).status).toBe(201);
    const refused = await send(app, form(), from("203.0.113.5"));
    expect(refused.status).toBe(429);
    expect(Number(refused.headers.get("retry-after"))).toBe(24 * 3600);
    expect(await errorOf(refused)).toMatchObject({ code: "too-many-requests", retryAfter: 24 * 3600 });
    expect((await send(app, form(), from("198.51.100.7"))).status).toBe(201);

    // Without TRUST_PROXY the header is ignored, so every client is the same one.
    const shared = makeApp(fakeLive());
    for (let i = 0; i < 3; i++) expect((await send(shared, form(), from(`192.0.2.${i}`))).status).toBe(201);
    expect((await send(shared, form(), from("192.0.2.99"))).status).toBe(429);
  });

  it("allows 10 per day for the whole installation", async () => {
    const clock = { at: START };
    const app = makeApp(fakeLive(), { ...ON, TRUST_PROXY: "yes" }, clock);
    for (let i = 0; i < 10; i++) expect((await send(app, form(), { "x-forwarded-for": `192.0.2.${i}` })).status).toBe(201);
    expect((await status(app)).leftToday).toBe(0);
    expect((await status(app)).available).toBe(false);
    const refused = await send(app, form(), { "x-forwarded-for": "192.0.2.200" });
    expect(refused.status).toBe(429);
    expect(refused.headers.get("retry-after")).toBe(String(12 * 3600));
  });

  it("gives the allowance back when the try-on failed without cost", async () => {
    const app = makeApp(fakeLive({ start: async () => finished({ status: "failed", failure: { kind: "budget-blocked", message: "This try-on would go over the credit budget, so it was not started.", retryable: false, creditSpent: false } }) }));
    const tried = await started(app);
    expect(tried.state).toMatchObject({ status: "failed", failure: { kind: "budget-blocked" } });
    expect((await status(app)).leftToday).toBe(10);
  });
});

describe("the key never leaks", () => {
  it("not when the provider throws an error holding it, on start or on a poll", async () => {
    const errors = vi.spyOn(console, "error").mockImplementation(() => undefined);
    const throwing = fakeLive({ start: async () => { throw new Error(`401 Unauthorized for key ${KEY} at https://api.example/v1`); } });
    const app = makeApp(throwing);
    const res = await send(app, form());
    const text = await res.text();
    expect(res.status).toBe(500);
    expect(JSON.parse(text)).toEqual({ error: { code: "server", message: MESSAGES.server } });
    expect(text).not.toContain(KEY);
    expect(await app.store.records.list("live-tries")).toEqual([]);
    expect(await app.store.blobs.get(throwing.starts[0]!.person.hash)).toBeNull();
    expect((await status(app)).leftToday).toBe(9);

    const polling = makeApp(fakeLive({ check: async () => { throw new TypeError(`bad header Authorization: Bearer ${KEY}`); } }));
    const tried = await started(polling);
    const poll = await read(polling, tried.id);
    expect(poll.status).toBe(500);
    expect(await poll.text()).not.toContain(KEY);

    expect(errors).toHaveBeenCalled();
    expect(JSON.stringify(errors.mock.calls)).not.toContain(KEY);
    expect(errors.mock.calls).toEqual([["POST /api/live", "Error"], ["GET /api/live/[id]", "TypeError"]]);
  });
});
