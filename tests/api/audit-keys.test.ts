/** Who may change a check: the browser that started it, or one that opened its unlock link. Everyone else reads. */
import sharp from "sharp";
import { beforeEach, describe, expect, it } from "vitest";
import { cellKey, type Audit, type Source } from "@/core/domain";
import { createApp, type App } from "@/server/app";
import { failed, finished } from "@/server/providers/progress";
import { advanceAudit, createAudit, deleteAudit, deleteOverride, getAudit, putOverride, retryRun, unlockAudit } from "@/server/routes/audits";
import { createMemoryStore, type Store } from "@/server/store/memory-store";
import { ApiErrorSchema, AuditReplySchema } from "@/shared/api";

const HOST = "shop.example";
const SOURCE: Source = { mode: "simulated", simulatorVersion: "test", seed: 1 };
const params = <P>(value: P): Promise<P> => Promise.resolve(value);

let app: App;
let store: Store;
let audit: Audit;
let setCookie: string;
let cookie: string;
let key: string;

function request(path: string, method: string, headers: Record<string, string> = {}, body?: unknown): Request {
  return new Request(`https://${HOST}${path}`, { method, headers: { host: HOST, ...headers }, ...(body === undefined ? {} : { body: JSON.stringify(body) }) });
}
const start = async (headers: Record<string, string> = {}): Promise<Response> =>
  createAudit(app)(request("/api/audits", "POST", { "content-type": "application/json", ...headers }, { name: "Spring", mode: "simulated", scenario: "first", productIds: ["halfmoon-logo-tee"], personIds: ["m1"], control: false }));

const decide = (send: string): Promise<Response> =>
  putOverride(app)(request(`/api/audits/${audit.id}/overrides/${key}`, "PUT", { cookie: send, "content-type": "application/json" }, { verdict: "warn", note: "Checked by Sam" }), params({ id: audit.id, key }));

beforeEach(async () => {
  const bytes = new Uint8Array(await sharp({ create: { width: 96, height: 144, channels: 3, background: "#ccaa88" } }).jpeg().toBuffer());
  store = createMemoryStore();
  app = createApp({
    store, env: {},
    provider: () => ({
      mode: "simulated",
      start: async () => finished({ status: "success", bytes, mime: "image/jpeg", source: SOURCE, latencyMs: 5 }),
      check: async () => failed({ kind: "failed", message: "Nothing to check.", retryable: false }, false),
    }),
  });
  const res = await start();
  audit = AuditReplySchema.parse(await res.json()).audit;
  setCookie = res.headers.get("set-cookie") ?? "";
  cookie = setCookie.split(";")[0] ?? "";
  key = cellKey("halfmoon-logo-tee", "m1");
  await advanceAudit(app)(request(`/api/audits/${audit.id}/advance`, "POST"), params({ id: audit.id }));
});

describe("edit access", () => {
  it("gives the starting browser a cookie that scripts and other sites cannot use", () => {
    expect(setCookie).toContain(`lla_edit_${audit.id}=`);
    expect(setCookie).toMatch(/HttpOnly/);
    expect(setCookie).toMatch(/SameSite=Lax/);
    expect(setCookie).toMatch(/Secure/);
    expect(setCookie).toMatch(/Path=\//);
  });

  it("leaves Secure off on plain http, so the app still works on localhost", async () => {
    const res = await createAudit(app)(new Request("http://localhost:3000/api/audits", { method: "POST", headers: { host: "localhost:3000", "content-type": "application/json" }, body: JSON.stringify({ name: "x", mode: "simulated", scenario: "first", productIds: ["halfmoon-logo-tee"], personIds: ["m1"] }) }));
    expect(res.headers.get("set-cookie")).not.toMatch(/Secure/);
  });

  it("stores a hash of the key and never the key", async () => {
    const secret = cookie.split("=")[1]!;
    expect(secret.length).toBeGreaterThanOrEqual(32);
    const saved = JSON.stringify(await store.records.read("audit-keys", audit.id));
    expect(saved).not.toContain(secret);
    expect(JSON.stringify(await (await getAudit(app)(request(`/api/audits/${audit.id}`, "GET"), params({ id: audit.id }))).json())).not.toContain(secret);
  });

  it("lets anyone with the link read, and only the owner change", async () => {
    expect((await getAudit(app)(request(`/api/audits/${audit.id}`, "GET"), params({ id: audit.id }))).status).toBe(200);
    const other = AuditReplySchema.parse(await (await start()).clone().json()).audit;
    for (const send of ["", `lla_edit_${audit.id}=nope`, `lla_edit_${other.id}=${cookie.split("=")[1]}`]) {
      const replies = [
        await decide(send),
        await deleteOverride(app)(request(`/api/audits/${audit.id}/overrides/${key}`, "DELETE", { cookie: send }), params({ id: audit.id, key })),
        await deleteAudit(app)(request(`/api/audits/${audit.id}`, "DELETE", { cookie: send }), params({ id: audit.id })),
        await retryRun(app)(request(`/api/audits/${audit.id}/runs/x/retry`, "POST", { cookie: send }), params({ id: audit.id, run: "x" })),
      ];
      for (const res of replies) {
        expect(res.status).toBe(403);
        expect(ApiErrorSchema.parse(await res.json()).error).toMatchObject({ code: "read-only" });
      }
    }
    expect((await app.engine.get(audit.id))?.overrides).toEqual({});
    expect((await decide(`theme=dark; ${cookie}; other=1`)).status).toBe(200);
  });

  it("opens editing from an unlock link and refuses a wrong one", async () => {
    const link = await app.auditKeys.issueLink("live-check-1");
    const opened = await unlockAudit(app)(request(`/api/audits/live-check-1/unlock?key=${link}`, "GET"), params({ id: "live-check-1" }));
    expect(opened.status).toBe(303);
    expect(opened.headers.get("location")).toBe("/audits/live-check-1");
    expect(opened.headers.get("referrer-policy")).toBe("no-referrer");
    expect(await app.auditKeys.mayEdit("live-check-1", opened.headers.get("set-cookie")!.split(";")[0]!)).toBe(true);
    const again = await unlockAudit(app)(request(`/api/audits/live-check-1/unlock?key=${link}`, "GET"), params({ id: "live-check-1" }));
    expect(again.status, "an unlock link works once").toBe(403);
    expect(opened.headers.get("set-cookie")).not.toContain(link);
    const wrong = await unlockAudit(app)(request("/api/audits/live-check-1/unlock?key=nope", "GET"), params({ id: "live-check-1" }));
    expect(wrong.status).toBe(403);
    expect(wrong.headers.get("set-cookie")).toBeNull();
  });

  it("keeps the first browser's access after many command-line runs", async () => {
    for (let i = 0; i < 40; i++) await app.auditKeys.issueLink(audit.id);
    expect(await app.auditKeys.mayEdit(audit.id, cookie)).toBe(true);
  });

  it("keeps a browser that opened a later link, however many runs follow, and retires links nobody opened", async () => {
    const ignored = await app.auditKeys.issueLink("live-check-2");
    const own = await app.auditKeys.exchange("live-check-2", await app.auditKeys.issueLink("live-check-2"));
    for (let i = 0; i < 40; i++) await app.auditKeys.issueLink("live-check-2");
    expect(await app.auditKeys.fits("live-check-2", own!)).toBe(true);
    expect(await app.auditKeys.exchange("live-check-2", ignored), "an old link left in a log").toBeNull();
  });

  it("does not take an unopened link as a cookie", async () => {
    const link = await app.auditKeys.issueLink("live-check-3");
    expect(await app.auditKeys.mayEdit("live-check-3", `lla_edit_live-check-3=${link}`)).toBe(false);
  });

  it("never restarts a paid try-on from the web, where no price is shown", async () => {
    await store.records.update("audits", audit.id, (value) => ({ ...(value as Audit), mode: "live", runs: [] }));
    const res = await retryRun(app)(request(`/api/audits/${audit.id}/runs/x/retry`, "POST", { cookie }), params({ id: audit.id, run: "x" }));
    expect(res.status).toBe(409);
    expect(ApiErrorSchema.parse(await res.json()).error.message).toMatch(/command line/);
  });

  it("refuses to compare a check with one of another kind", async () => {
    await store.records.update("audits", audit.id, (value) => ({ ...(value as Audit), mode: "live", runs: [] }));
    const res = await createAudit(app)(request("/api/audits", "POST", { "content-type": "application/json" }, { name: "Again", mode: "simulated", scenario: "update", productIds: ["halfmoon-logo-tee"], personIds: ["m1"], baselineId: audit.id }));
    expect(res.status).toBe(400);
    expect(ApiErrorSchema.parse(await res.json()).error.message).toMatch(/same kind/);
  });

  it("forgets the key when the check is deleted", async () => {
    expect((await deleteAudit(app)(request(`/api/audits/${audit.id}`, "DELETE", { cookie }), params({ id: audit.id }))).status).toBe(204);
    expect(await store.records.read("audit-keys", audit.id)).toBeNull();
  });

  it("refuses to approve a preview that has not finished, but lets a person hold it back", async () => {
    const fresh = await start();
    audit = AuditReplySchema.parse(await fresh.clone().json()).audit;
    cookie = fresh.headers.get("set-cookie")!.split(";")[0]!;
    const res = await decide(cookie);
    expect(res.status).toBe(409);
    expect(ApiErrorSchema.parse(await res.json()).error.message).toMatch(/not finished/);
    const hold = await putOverride(app)(request(`/api/audits/${audit.id}/overrides/${key}`, "PUT", { cookie, "content-type": "application/json" }, { verdict: "check", note: "Hold it" }), params({ id: audit.id, key }));
    expect(hold.status).toBe(200);
  });
});
