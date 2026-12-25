/**
 * The audit routes, the gate and the public pictures, called as plain functions on a memory store.
 * Try-ons come from fake providers that return a small JPEG at once, so nothing is drawn or paid for.
 */
import sharp from "sharp";
import { afterEach, describe, expect, it, vi } from "vitest";
import { cell, matrix } from "@/core/audit";
import { cellKey, isDone, type Audit, type Finding, type Reading, type Run, type Source } from "@/core/domain";
import type { TryOnProvider } from "@/server/contracts";
import { createApp, type App } from "@/server/app";
import { MESSAGES } from "@/server/http";
import { createLedger } from "@/server/ledger";
import { failed, finished } from "@/server/providers/progress";
import { advanceAudit, createAudit, deleteAudit, deleteOverride, exportAudit, getAudit, putOverride, retryRun } from "@/server/routes/audits";
import { DEFAULT_CAPTION, getGate } from "@/server/routes/gate";
import { createPrivateBlobs } from "@/server/live-tries";
import { getImage, getPersonPhoto, getShirt } from "@/server/routes/pictures";
import { createMemoryStore, sha256Hex, type Store } from "@/server/store/memory-store";
import { ApiErrorSchema, AuditReplySchema, GateReplySchema, type NewAuditInput } from "@/shared/api";

const HOST = "localhost:3000";
const SOURCE: Source = { mode: "simulated", simulatorVersion: "test", seed: 1 };

async function jpeg(width = 96, height = 144): Promise<Uint8Array<ArrayBuffer>> {
  return new Uint8Array(await sharp({ create: { width, height, channels: 3, background: { r: 210, g: 190, b: 170 } } }).jpeg().toBuffer());
}

const succeeding = (bytes: Uint8Array): TryOnProvider => ({
  mode: "simulated",
  start: async () => finished({ status: "success", bytes, mime: "image/jpeg", source: SOURCE, latencyMs: 5 }),
  check: async () => failed({ kind: "failed", message: "Nothing to check.", retryable: false }, false),
});

const failing: TryOnProvider = {
  mode: "simulated",
  start: async () => failed({ kind: "service-down", message: "The try-on service is not answering right now.", retryable: true }, false),
  check: async () => failed({ kind: "failed", message: "Nothing to check.", retryable: false }, false),
};

function makeApp(provider: TryOnProvider | null, store: Store = createMemoryStore()): App {
  return createApp({ store, env: {}, provider: () => provider });
}

/** Cookies by audit id, filled by create() and sent along the way a browser would. A stranger sends an empty one. */
const jar = new Map<string, string>();
function request(path: string, init: { method?: string; body?: BodyInit; headers?: Record<string, string> } = {}): Request {
  const { headers = {}, ...rest } = init;
  const cookie = headers.cookie ?? jar.get(/^\/api\/audits\/([^/?]+)/.exec(path)?.[1] ?? "") ?? "";
  return new Request(`http://${HOST}${path}`, { ...rest, headers: { host: HOST, ...headers, cookie } });
}
const post = (path: string, body: unknown, headers: Record<string, string> = {}): Request =>
  request(path, { method: "POST", body: JSON.stringify(body), headers: { "content-type": "application/json", ...headers } });
const params = <P>(value: P): Promise<P> => Promise.resolve(value);

const NEW_AUDIT: NewAuditInput = { name: "Spring check", mode: "simulated", scenario: "first", productIds: ["halfmoon-logo-tee"], personIds: ["m1"] };

async function create(app: App, body: unknown = NEW_AUDIT): Promise<Audit> {
  const res = await createAudit(app)(post("/api/audits", body));
  expect(res.status).toBe(201);
  const { audit } = AuditReplySchema.parse(await res.json());
  jar.set(audit.id, res.headers.get("set-cookie")!.split(";")[0]!);
  return audit;
}

async function runToEnd(app: App, id: string): Promise<Audit> {
  let audit: Audit | null = null;
  for (let i = 0; i < 5; i++) {
    const res = await advanceAudit(app)(request(`/api/audits/${id}/advance`, { method: "POST" }), params({ id }));
    expect(res.status).toBe(200);
    audit = AuditReplySchema.parse(await res.json()).audit;
    if (!audit.runs.some((r) => r.state.status === "queued" || r.state.status === "running")) return audit;
  }
  throw new Error(`Audit ${id} did not finish.`);
}

async function gate(app: App, query: Record<string, string>) {
  const res = await getGate(app)(request(`/api/gate?${new URLSearchParams(query).toString()}`));
  expect(res.status).toBe(200);
  expect(res.headers.get("cache-control")).toBe("no-store");
  return GateReplySchema.parse(await res.json());
}

async function errorOf(res: Response) {
  return ApiErrorSchema.parse(await res.json()).error;
}

afterEach(() => {
  vi.restoreAllMocks();
});

describe("audits from create to done", () => {
  it("creates, runs, exports and deletes an audit", async () => {
    const app = makeApp(succeeding(await jpeg()));
    const created = await create(app);
    expect(created.runs.map((r) => r.state.status)).toEqual(["queued", "queued", "queued"]);
    expect(created.mode).toBe("simulated");

    const done = await runToEnd(app, created.id);
    expect(done.runs.every(isDone)).toBe(true);

    const read = await getAudit(app)(request(`/api/audits/${created.id}`), params({ id: created.id }));
    expect(AuditReplySchema.parse(await read.json()).audit).toEqual(done);

    const csv = await exportAudit(app)(request(`/api/audits/${created.id}/export?format=csv`), params({ id: created.id }));
    expect(csv.status).toBe(200);
    expect(csv.headers.get("content-type")).toBe("text/csv; charset=utf-8");
    expect(csv.headers.get("content-disposition")).toBe(`attachment; filename="liar-liar-attire-${created.id}.csv"`);
    const text = await csv.text();
    expect(text.startsWith("Product,Person,Try,Try status,Our verdict,Final verdict")).toBe(true);
    const findings = done.runs.filter(isDone).filter((r) => r.garment.kind === "product").flatMap((r) => r.state.reading.findings);
    expect(text.trimEnd().split("\r\n")).toHaveLength(1 + findings.length);

    const asJson = await exportAudit(app)(request(`/api/audits/${created.id}/export?format=json`), params({ id: created.id }));
    expect(asJson.headers.get("content-disposition")).toBe(`attachment; filename="liar-liar-attire-${created.id}.json"`);
    const exported: unknown = await asJson.json();
    expect(exported).toMatchObject({ product: "Liar Liar Attire", notice: expect.stringContaining("Simulated"), audit: { id: created.id } });

    const image = done.runs.filter(isDone)[0]!.state.image;
    expect((await getImage(app)(request(`/api/images/${image}`), params({ hash: image }))).status).toBe(200);

    const del = (): Promise<Response> => deleteAudit(app)(request(`/api/audits/${created.id}`, { method: "DELETE" }), params({ id: created.id }));
    expect((await del()).status).toBe(204);
    expect((await del()).status).toBe(204);
    expect((await getAudit(app)(request(`/api/audits/${created.id}`), params({ id: created.id }))).status).toBe(404);
    expect((await getImage(app)(request(`/api/images/${image}`), params({ hash: image }))).status).toBe(404);
  });

  it("deleting an audit keeps pictures that another audit or the credit ledger still points to", async () => {
    const bytes = await jpeg();
    const image = sha256Hex(bytes);
    const app = makeApp(succeeding(bytes));
    // The same result bytes give the same hash, so both audits point at one stored picture.
    const first = await runToEnd(app, (await create(app)).id);
    const second = await runToEnd(app, (await create(app)).id);
    expect([...first.runs, ...second.runs].every((r) => isDone(r) && r.state.image === image)).toBe(true);
    const picture = async (): Promise<number> => (await getImage(app)(request(`/api/images/${image}`), params({ hash: image }))).status;
    const del = async (id: string): Promise<number> => (await deleteAudit(app)(request(`/api/audits/${id}`, { method: "DELETE" }), params({ id }))).status;

    expect(await del(first.id)).toBe(204);
    expect(await picture()).toBe(200);

    // A paid result in the ledger is reused by the next identical request, so it must stay too.
    const ledger = createLedger(app.store.records, { budget: 100 });
    await ledger.reserve("k1", "demo");
    await ledger.attachTryOn("k1", { attempt: 1, tryOnId: "tryon_paid_1" });
    await ledger.settle("k1", { image, mime: "image/jpeg", capturedAt: "2026-12-24T12:00:00.000Z", latencyMs: 5 });
    expect(await del(second.id)).toBe(204);
    expect(await picture()).toBe(200);
    expect(await app.store.records.list("audits")).toEqual([]);
  });

  it.each([
    ["an unknown product", { ...NEW_AUDIT, productIds: ["no-such-tee"] }],
    ["a fictional person", { ...NEW_AUDIT, personIds: ["p1"] }],
    ["an uploaded person", { ...NEW_AUDIT, personIds: ["upload-123"] }],
    ["the same product twice", { ...NEW_AUDIT, productIds: ["halfmoon-logo-tee", "halfmoon-logo-tee"] }],
    ["a missing baseline", { ...NEW_AUDIT, baselineId: "audit-gone" }],
    ["a live audit", { ...NEW_AUDIT, mode: "live" }],
    ["an extra field", { ...NEW_AUDIT, garmentUrl: "https://example.com/x.jpg" }],
  ])("refuses %s with 400", async (_what, body) => {
    const app = makeApp(null);
    const res = await createAudit(app)(post("/api/audits", body));
    expect(res.status).toBe(400);
    expect((await errorOf(res)).code).toBe("bad-request");
    expect(await app.store.records.list("audits")).toEqual([]);
  });

  it("refuses a body that is not JSON", async () => {
    const res = await createAudit(makeApp(null))(request("/api/audits", { method: "POST", body: "{name:" }));
    expect(res.status).toBe(400);
  });

  it("accepts a sample audit or an audit of its own as the baseline", async () => {
    const app = makeApp(null);
    const first = await create(app, { ...NEW_AUDIT, baselineId: "sample-first" });
    expect(first.baselineId).toBe("sample-first");
    expect((await create(app, { ...NEW_AUDIT, baselineId: first.id })).baselineId).toBe(first.id);
  });
});

describe("live checks", () => {
  it("are only watched by the page: advancing one starts and changes nothing", async () => {
    const start = vi.fn(succeeding(await jpeg()).start);
    const app = makeApp({ ...succeeding(await jpeg()), mode: "live", start });
    const audit = await app.engine.create({ name: "Paid check", mode: "live", productIds: ["halfmoon-logo-tee"], personIds: ["m1"] });
    const res = await advanceAudit(app)(request(`/api/audits/${audit.id}/advance`, { method: "POST" }), params({ id: audit.id }));
    expect(res.status).toBe(200);
    expect(AuditReplySchema.parse(await res.json()).audit).toEqual(audit);
    expect(await app.engine.get(audit.id)).toEqual(audit);
    expect(start).not.toHaveBeenCalled();
  });
});

describe("the sample audits", () => {
  it("can be read and exported", async () => {
    const app = makeApp(null);
    for (const id of ["sample-first", "sample-update"]) {
      const res = await getAudit(app)(request(`/api/audits/${id}`), params({ id }));
      expect(AuditReplySchema.parse(await res.json()).audit.id).toBe(id);
      const csv = await exportAudit(app)(request(`/api/audits/${id}/export?format=csv`), params({ id }));
      expect(csv.status).toBe(200);
      expect((await csv.text()).split("\r\n").length).toBeGreaterThan(2);
    }
  });

  it("cannot be changed, advanced or deleted", async () => {
    const app = makeApp(null);
    const audit = app.sampleAudit("sample-first")!;
    const id = audit.id;
    const key = cellKey(audit.productIds[0]!, audit.personIds[0]!);
    const replies = [
      await putOverride(app)(request(`/api/audits/${id}/overrides/${encodeURIComponent(key)}`, { method: "PUT", body: JSON.stringify({ verdict: "safe", note: "Looks fine" }) }), params({ id, key: encodeURIComponent(key) })),
      await deleteOverride(app)(request(`/api/audits/${id}/overrides/${key}`, { method: "DELETE" }), params({ id, key })),
      await advanceAudit(app)(request(`/api/audits/${id}/advance`, { method: "POST" }), params({ id })),
      await deleteAudit(app)(request(`/api/audits/${id}`, { method: "DELETE" }), params({ id })),
    ];
    for (const res of replies) {
      expect(res.status).toBe(409);
      expect(await errorOf(res)).toEqual({ code: "conflict", message: "This check ships with the app, so it cannot be changed here. Start your own check to keep decisions." });
    }
    expect(app.sampleAudit("sample-first")).toEqual(audit);
  });
});

describe("retrying a run", () => {
  const retry = (app: App, id: string, run: string, headers: Record<string, string> = {}): Promise<Response> =>
    retryRun(app)(request(`/api/audits/${id}/runs/${run}/retry`, { method: "POST", headers }), params({ id, run }));

  it("puts a failed retryable run back to queued and leaves the others alone", async () => {
    const app = makeApp(failing);
    const audit = await runToEnd(app, (await create(app)).id);
    const run = audit.runs[0]!;
    expect(run.state).toMatchObject({ status: "failed", failure: { retryable: true } });

    const res = await retry(app, audit.id, encodeURIComponent(run.id));
    expect(res.status).toBe(200);
    const after = AuditReplySchema.parse(await res.json()).audit;
    expect(after.runs.find((r) => r.id === run.id)?.state).toEqual({ status: "queued" });
    expect(after.runs.filter((r) => r.id !== run.id)).toEqual(audit.runs.filter((r) => r.id !== run.id));
    expect(await app.engine.get(audit.id)).toEqual(after);
  });

  it("refuses a done run or a final failure with 409", async () => {
    const done = makeApp(succeeding(await jpeg()));
    const finished = await runToEnd(done, (await create(done)).id);
    const doneReply = await retry(done, finished.id, finished.runs[0]!.id);
    expect(doneReply.status).toBe(409);
    expect((await errorOf(doneReply)).code).toBe("conflict");

    // With no try-on key every run fails as not configured, which a retry cannot fix.
    const off = makeApp(null);
    const failed = await runToEnd(off, (await create(off)).id);
    expect(failed.runs[0]!.state).toMatchObject({ status: "failed", failure: { retryable: false } });
    expect((await retry(off, failed.id, failed.runs[0]!.id)).status).toBe(409);
    expect(await off.engine.get(failed.id)).toEqual(failed);
  });

  it("replies 404 for an unknown run or audit, 400 for a bad audit id, 409 for a sample and 403 for another site", async () => {
    const app = makeApp(failing);
    const audit = await runToEnd(app, (await create(app)).id);
    expect((await retry(app, audit.id, "no-such-run")).status).toBe(404);
    expect((await retry(app, "audit-nope", audit.runs[0]!.id)).status).toBe(404);
    expect((await retry(app, "Bad Id!", audit.runs[0]!.id)).status).toBe(400);
    for (const id of ["sample-first", "clothsy-real"]) {
      const shipped = app.sampleAudit(id)!;
      const reply = await retry(app, shipped.id, shipped.runs[0]!.id);
      expect(reply.status).toBe(409);
      expect(await errorOf(reply)).toEqual({ code: "conflict", message: MESSAGES.sampleReadOnly });
    }
    expect((await retry(app, audit.id, audit.runs[0]!.id, { origin: "https://evil.example" })).status).toBe(403);
    expect(await app.engine.get(audit.id)).toEqual(audit);
  });
});

describe("the gate", () => {
  it("points at the shipped pictures for the sample audits", async () => {
    const app = makeApp(null);
    const cells = ["sample-first", "sample-update"].flatMap((id) => {
      const audit = app.sampleAudit(id)!;
      return matrix(audit).map((c) => ({ audit, c }));
    });
    // The shipped samples have warn and check cells only, so "safe" is covered with hand-made readings below.
    for (const verdict of ["warn", "check"] as const) {
      const found = cells.find((x) => x.c.final === verdict);
      if (!found) throw new Error(`The sample audits have no ${verdict} cell.`);
      const { audit, c } = found;
      const reply = await gate(app, { audit: audit.id, product: c.productId, person: c.personId });
      const image = c.runs.find(isDone)!.state.image;
      expect(reply.label).toBe("Simulated try-on");
      expect(reply.mode).toBe("simulated");
      expect(reply.decidedBy).toBe("checker");
      expect(reply.reason).toBe(c.decision!.reason);
      if (verdict === "warn") expect(reply).toMatchObject({ show: "caption", image: `/sample/${image}.jpg`, caption: c.decision!.shopperCaption });
      if (verdict === "check") expect(reply).toMatchObject({ show: "photo", image: null, caption: null });
    }
  });

  it("calls the real check what it is and points at its shipped pictures", async () => {
    const app = makeApp(null);
    const audit = app.sampleAudit("clothsy-real")!;
    for (const c of matrix(audit)) {
      const reply = await gate(app, { audit: audit.id, product: c.productId, person: c.personId });
      expect(reply.mode).toBe("replay");
      if (c.final === "check") expect(reply).toMatchObject({ show: "photo", image: null });
      else expect(reply).toMatchObject({ show: c.final === "safe" ? "preview" : "caption", image: `/sample/${c.runs.find(isDone)!.state.image}.jpg`, label: "AI-generated try-on" });
    }
  });

  it("gives each of its three answers from our checker's decision", async () => {
    const bytes = await jpeg();
    const app = makeApp(null);
    const image = await app.store.blobs.put(bytes, "image/jpeg");
    const finding = (outcome: Finding["outcome"], severity: Finding["severity"]): Finding => ({
      check: "color", outcome, severity, headline: "The color is off.", because: "Measured on the chest.", measured: 2, expected: 0, tolerance: 3,
      unit: "delta-e", confidence: 0.9, marks: [], regions: [],
    });
    const reading = (f: Finding): Reading => ({ kind: "product", thresholdsVersion: "test", imageWidth: 96, imageHeight: 144, findings: [f, ...(["place", "length", "silhouette", "print", "logo", "outfit"] as const).map((check) => ({ ...finding("ok", "none"), check }))], marks: [], measuredInMs: 1 });
    /** An audit whose only product run is done with the given finding. Written straight to the store. */
    const auditWith = async (f: Finding): Promise<Audit> => {
      const created = await create(app, { ...NEW_AUDIT, control: false });
      const runs = created.runs.map((r): Run => ({
        ...r,
        state: { status: "done", startedAt: created.createdAt, finishedAt: created.createdAt, latencyMs: 5, image, source: SOURCE, reading: reading(r.garment.kind === "product" ? f : finding("ok", "none")) },
      }));
      const audit = { ...created, runs };
      await app.store.records.write("audits", audit.id, audit);
      return audit;
    };
    const ask = (audit: Audit) => gate(app, { audit: audit.id, product: audit.productIds[0]!, person: audit.personIds[0]! });
    const base = { image: `/api/images/${image}`, label: "Simulated try-on", mode: "simulated", decidedBy: "checker" } as const;

    expect(await ask(await auditWith(finding("ok", "none")))).toMatchObject({ ...base, show: "preview", caption: null });
    expect(await ask(await auditWith(finding("changed", "minor")))).toMatchObject({ ...base, show: "caption", caption: "AI preview. The color may look different in person." });
    expect(await ask(await auditWith(finding("changed", "major")))).toMatchObject({ ...base, show: "photo", image: null, caption: null, reason: "The color is off." });
  });

  it("follows a person's decision, and goes back to ours when it is removed", async () => {
    const bytes = await jpeg();
    const app = makeApp(succeeding(bytes));
    const audit = await runToEnd(app, (await create(app)).id);
    const [product, person] = [audit.productIds[0]!, audit.personIds[0]!];
    const key = cellKey(product, person);
    const query = { audit: audit.id, product, person };
    const ours = cell(audit, product, person).decision!;

    const decide = async (verdict: string) => {
      const res = await putOverride(app)(
        request(`/api/audits/${audit.id}/overrides/${encodeURIComponent(key)}`, { method: "PUT", body: JSON.stringify({ verdict, note: "Checked by Sam" }) }),
        params({ id: audit.id, key: encodeURIComponent(key) }),
      );
      expect(res.status).toBe(200);
      return AuditReplySchema.parse(await res.json()).audit;
    };

    expect((await decide("warn")).overrides[key]).toMatchObject({ verdict: "warn", note: "Checked by Sam" });
    expect(await gate(app, query)).toMatchObject({
      show: "caption", image: `/api/images/${sha256Hex(bytes)}`, caption: ours.shopperCaption ?? DEFAULT_CAPTION, decidedBy: "person", label: "Simulated try-on",
    });
    await decide("safe");
    expect(await gate(app, query)).toMatchObject({ show: "preview", caption: null, decidedBy: "person" });
    await decide("check");
    expect(await gate(app, query)).toMatchObject({ show: "photo", image: null, decidedBy: "person" });

    const cleared = await deleteOverride(app)(request(`/api/audits/${audit.id}/overrides/${key}`, { method: "DELETE" }), params({ id: audit.id, key }));
    expect(AuditReplySchema.parse(await cleared.json()).audit.overrides).toEqual({});
    expect((await gate(app, query)).decidedBy).toBe("checker");
    expect((await gate(app, query)).show).toBe({ safe: "preview", warn: "caption", check: "photo" }[ours.verdict]);
  });

  it("uses the general caption for a warning decided by hand when ours has none", async () => {
    const app = makeApp(succeeding(await jpeg()));
    const audit = await runToEnd(app, (await create(app)).id);
    const [product, person] = [audit.productIds[0]!, audit.personIds[0]!];
    const ours = cell(audit, product, person).decision!;
    // A fake image gives no reading, so our decision is "check" with no caption to borrow.
    expect(ours.shopperCaption).toBeNull();
    const key = cellKey(product, person);
    await putOverride(app)(request(`/api/audits/${audit.id}/overrides/${key}`, { method: "PUT", body: JSON.stringify({ verdict: "warn", note: "Fine with a caption" }) }), params({ id: audit.id, key }));
    expect((await gate(app, { audit: audit.id, product, person })).caption).toBe("AI preview. Details may differ from the real garment.");
  });

  it.each([
    ["an unknown audit", { audit: "audit-nope", product: "halfmoon-logo-tee", person: "m1" }],
    ["a bad audit id", { audit: "../etc", product: "halfmoon-logo-tee", person: "m1" }],
    ["a missing product", { audit: "sample-first", person: "m1" }],
    ["a pair outside the audit", { audit: "sample-first", product: "halfmoon-logo-tee", person: "p9" }],
  ])("shows the photo for %s", async (_what, query) => {
    const reply = await gate(makeApp(null), query);
    expect(reply).toMatchObject({ show: "photo", image: null, caption: null, decidedBy: "nobody" });
  });

  it("shows the photo while a try-on is waiting, and after it failed", async () => {
    const app = makeApp(failing);
    const audit = await create(app);
    const query = { audit: audit.id, product: audit.productIds[0]!, person: audit.personIds[0]! };
    expect(await gate(app, query)).toMatchObject({ show: "photo", decidedBy: "nobody" });
    const after = await runToEnd(app, audit.id);
    expect(after.runs.every((r) => r.state.status === "failed")).toBe(true);
    expect(await gate(app, query)).toMatchObject({ show: "photo", image: null, decidedBy: "nobody", label: "Simulated try-on" });
  });

  it("shows the photo when the store throws, and logs only the error's name", async () => {
    const base = createMemoryStore();
    const broken: Store = { blobs: base.blobs, records: { ...base.records, read: async () => { throw new TypeError("disk at C:\\secret\\path failed"); } } };
    const errors = vi.spyOn(console, "error").mockImplementation(() => undefined);
    const reply = await gate(makeApp(null, broken), { audit: "audit-abc", product: "halfmoon-logo-tee", person: "m1" });
    expect(reply).toMatchObject({ show: "photo", image: null, decidedBy: "nobody", mode: null });
    expect(errors.mock.calls).toEqual([["GET /api/gate", "TypeError"]]);
  });
});

describe("ids and keys", () => {
  it.each(["Bad Id!", "-abc", "ab", "a".repeat(65)])("refuses the audit id %j with 400", async (id) => {
    const app = makeApp(null);
    expect((await getAudit(app)(request("/api/audits/x"), params({ id }))).status).toBe(400);
    expect((await exportAudit(app)(request("/api/audits/x/export"), params({ id }))).status).toBe(400);
  });

  it("replies 404 for an audit that does not exist", async () => {
    const res = await getAudit(makeApp(null))(request("/api/audits/audit-nope"), params({ id: "audit-nope" }));
    expect(res.status).toBe(404);
    expect((await errorOf(res)).code).toBe("not-found");
  });

  it("replies 404 for an override key that is not a cell of the audit", async () => {
    const app = makeApp(null);
    const audit = await create(app);
    for (const key of [cellKey("harbor-stripe-tee", "m1"), cellKey("halfmoon-logo-tee", "m2"), "halfmoon-logo-tee", "%E0%A4%A"]) {
      const res = await putOverride(app)(request(`/api/audits/${audit.id}/overrides/x`, { method: "PUT", body: JSON.stringify({ verdict: "safe", note: "Looks fine" }) }), params({ id: audit.id, key }));
      expect(res.status).toBe(404);
    }
    const missing = await putOverride(app)(request("/api/audits/audit-nope/overrides/x", { method: "PUT", body: "{}" }), params({ id: "audit-nope", key: cellKey("halfmoon-logo-tee", "m1") }));
    expect(missing.status).toBe(404);
  });

  it("refuses an override without a note", async () => {
    const app = makeApp(null);
    const audit = await create(app);
    const key = cellKey("halfmoon-logo-tee", "m1");
    const res = await putOverride(app)(request(`/api/audits/${audit.id}/overrides/${key}`, { method: "PUT", body: JSON.stringify({ verdict: "safe" }) }), params({ id: audit.id, key }));
    expect(res.status).toBe(400);
  });

  it("checks picture hashes and only serves the photo set", async () => {
    const app = makeApp(null);
    expect((await getImage(app)(request("/api/images/x"), params({ hash: "not-a-hash" }))).status).toBe(400);
    expect((await getImage(app)(request("/api/images/x"), params({ hash: "A".repeat(64) }))).status).toBe(400);
    expect((await getImage(app)(request("/api/images/x"), params({ hash: "a".repeat(64) }))).status).toBe(404);
  });

  it("never hands out a shopper's picture that is saved while someone asks for it", async () => {
    const memory = createMemoryStore();
    const bytes = await jpeg();
    const hash = sha256Hex(bytes);
    let arrives: (() => Promise<unknown>) | null = null;
    // The shopper's picture lands in the middle of the request, right before the bytes are read.
    const app = makeApp(null, { ...memory, blobs: { ...memory.blobs, get: async (h) => {
      const save = arrives;
      arrives = null;
      await save?.();
      return memory.blobs.get(h);
    } } });
    const hold = createPrivateBlobs(memory, { discard: async () => undefined } as never);
    arrives = () => hold.hold("someone", bytes, "image/jpeg");
    expect((await getImage(app)(request(`/api/images/${hash}`), params({ hash }))).status).toBe(404);
    for (const id of ["upload-1", "../m1", "m9"]) expect((await getPersonPhoto(app)(request("/api/people/x/photo"), params({ id }))).status).toBe(404);
    for (const id of ["m1", "p1"]) {
      const res = await getPersonPhoto(app)(request(`/api/people/${id}/photo`), params({ id }));
      expect(res.status).toBe(200);
      expect(res.headers.get("content-type")).toBe("image/jpeg");
      expect((await sharp(new Uint8Array(await res.arrayBuffer())).metadata()).format).toBe("jpeg");
    }
  });

  it("serves audit pictures unchanged with long caching", async () => {
    const bytes = await jpeg();
    const app = makeApp(null);
    const hash = await app.store.blobs.put(bytes, "image/jpeg");
    const res = await getImage(app)(request(`/api/images/${hash}`), params({ hash }));
    expect(res.headers.get("content-type")).toBe("image/jpeg");
    expect(res.headers.get("cache-control")).toBe("public, max-age=31536000, immutable");
    expect(res.headers.get("x-content-type-options")).toBe("nosniff");
    expect(new Uint8Array(await res.arrayBuffer())).toEqual(bytes);
  });
});

describe("request guards", () => {
  it("refuses a JSON body over 64 KB even without a content-length", async () => {
    const big = JSON.stringify({ ...NEW_AUDIT, name: "x".repeat(70 * 1024) });
    // A Request made here carries no content-length header, so only counting the bytes can catch this.
    const req = request("/api/audits", { method: "POST", body: big, headers: { "content-type": "application/json" } });
    expect(req.headers.get("content-length")).toBeNull();
    const res = await createAudit(makeApp(null))(req);
    expect(res.status).toBe(413);
    expect((await errorOf(res)).code).toBe("too-large");
  });

  it("refuses changes from another site's page", async () => {
    const app = makeApp(null);
    const audit = await create(app);
    const evil = { origin: "https://evil.example" };
    const replies = [
      await createAudit(app)(post("/api/audits", NEW_AUDIT, evil)),
      await deleteAudit(app)(request(`/api/audits/${audit.id}`, { method: "DELETE", headers: evil }), params({ id: audit.id })),
      await advanceAudit(app)(request(`/api/audits/${audit.id}/advance`, { method: "POST", headers: { origin: "null" } }), params({ id: audit.id })),
    ];
    for (const res of replies) {
      expect(res.status).toBe(403);
      expect((await errorOf(res)).code).toBe("bad-request");
    }
    expect(await app.store.records.list("audits")).toEqual([audit.id]);
    expect((await createAudit(app)(post("/api/audits", NEW_AUDIT, { origin: `http://${HOST}` }))).status).toBe(201);
  });

  it("allows 10 new audits per client per hour, then replies 429 with retry-after", async () => {
    let at = Date.parse("2026-12-24T12:00:00Z");
    const app = createApp({ store: createMemoryStore(), env: {}, now: () => new Date(at) });
    for (let i = 0; i < 10; i++) expect((await createAudit(app)(post("/api/audits", NEW_AUDIT))).status).toBe(201);
    const refused = await createAudit(app)(post("/api/audits", NEW_AUDIT));
    expect(refused.status).toBe(429);
    expect(refused.headers.get("retry-after")).toBe("3600");
    expect(await errorOf(refused)).toMatchObject({ code: "too-many-requests", retryAfter: 3600 });
    at += 3_600_001;
    expect((await createAudit(app)(post("/api/audits", NEW_AUDIT))).status).toBe(201);
  });

  it("replies 500 with the fixed message, and logs only the route and the error's name", async () => {
    const app = makeApp({ ...failing, start: async () => { throw new RangeError("token sk_live_123 at /srv/app/x.ts:4"); } });
    const audit = await create(app);
    const errors = vi.spyOn(console, "error").mockImplementation(() => undefined);
    const res = await advanceAudit(app)(request(`/api/audits/${audit.id}/advance`, { method: "POST" }), params({ id: audit.id }));
    expect(res.status).toBe(500);
    expect(await res.json()).toEqual({ error: { code: "server", message: MESSAGES.server } });
    expect(MESSAGES.server).toBe("Something went wrong on our side.");
    expect(errors.mock.calls).toEqual([["POST /api/audits/[id]/advance", "RangeError"]]);
  });
});

describe("the test shirt", () => {
  it("is a drawing by default and the exact design as json", async () => {
    const svg = await getShirt()(request("/api/shirt"));
    expect(svg.headers.get("content-type")).toBe("image/svg+xml; charset=utf-8");
    expect(svg.headers.get("content-disposition")).toBeNull();
    expect(await svg.text()).toMatch(/^<svg[\s\S]*<\/svg>\s*$/);

    const res = await getShirt()(request("/api/shirt?design=grid&format=json&download=1"));
    expect(res.headers.get("content-disposition")).toBe('attachment; filename="test-shirt-grid-v2.json"');
    expect(await res.json()).toMatchObject({ shirtVersion: "2", design: { id: "grid", version: "2" } });
  });

  it.each(["design=zigzag", "format=png"])("refuses %s", async (query) => {
    expect((await getShirt()(request(`/api/shirt?${query}`))).status).toBe(400);
  });
});
