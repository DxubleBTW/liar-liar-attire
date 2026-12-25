/**
 * Small live checks a judge starts in the browser with a private code. The real provider and ledger run against a
 * Clothsy that lives inside this process, so every credit is counted and none is real.
 */
import { afterEach, describe, expect, it, vi } from "vitest";
import { isDone, type Audit } from "@/core/domain";
import { createApp, type App } from "@/server/app";
import { JUDGE_DAILY_CREDITS } from "@/server/judge-checks";
import { advanceAudit, createAudit, deleteAudit, retryRun } from "@/server/routes/audits";
import { getImage } from "@/server/routes/pictures";
import { createMemoryStore, type Store } from "@/server/store/memory-store";
import { ApiErrorSchema, AuditReplySchema } from "@/shared/api";
import { fakeClock, fakeClothsy, FAKE_KEY, type FakeClock, type FakeClothsy } from "../cli/fakes";

const HOST = "localhost:3000";
const CODE = "K7MF-29QX-BT4H";
const ENV = { LIVE_TRYON_ENABLED: "yes", CLOTHSY_API_KEY: FAKE_KEY, LIVE_CREDIT_BUDGET: "15", LIVE_CHECK_CODE: CODE } as const;
const CHECK = { mode: "live", code: CODE, name: "Judge check", productIds: ["halfmoon-logo-tee"], personIds: ["p1"] } as const;

interface Setup { app: App; fake: FakeClothsy; clock: FakeClock; store: Store; handedOver: string[] }
function setup(change: Record<string, string | undefined> = {}, store: Store = { ...createMemoryStore(), keepsForHours: 168 }): Setup {
  const clock = fakeClock();
  const fake = fakeClothsy(clock);
  const handedOver: string[] = [];
  const finishLater = async (id: string): Promise<void> => { handedOver.push(id); };
  return { app: createApp({ store, env: { ...ENV, ...change }, now: () => clock.now(), wiring: fake.wiring, finishLater }), fake, clock, store, handedOver };
}

const request = (path: string, body?: unknown, cookie = ""): Request =>
  new Request(`http://${HOST}${path}`, { method: "POST", headers: { host: HOST, cookie, "content-type": "application/json" }, ...(body === undefined ? {} : { body: JSON.stringify(body) }) });
const start = (app: App, change: Record<string, unknown> = {}): Promise<Response> => createAudit(app)(request("/api/audits", { ...CHECK, ...change }));
const errorOf = async (res: Response): Promise<{ status: number; code: string; message: string }> => ({ status: res.status, ...ApiErrorSchema.parse(await res.json()).error });

async function started(app: App, change: Record<string, unknown> = {}): Promise<{ audit: Audit; cookie: string }> {
  const res = await start(app, change);
  expect(res.status).toBe(201);
  return { audit: AuditReplySchema.parse(await res.json()).audit, cookie: res.headers.get("set-cookie")!.split(";")[0]! };
}
async function step({ app, clock }: Setup, id: string): Promise<Audit> {
  clock.at += 3_000;
  const res = await advanceAudit(app)(request(`/api/audits/${id}/advance`), Promise.resolve({ id }));
  expect(res.status).toBe(200);
  return AuditReplySchema.parse(await res.json()).audit;
}
async function finished(s: Setup, id: string): Promise<Audit> {
  for (let i = 0; i < 12; i++) {
    const audit = await step(s, id);
    if (audit.runs.every((r) => r.state.status === "done" || r.state.status === "failed")) return audit;
  }
  throw new Error("The check never finished.");
}

afterEach(() => {
  vi.restoreAllMocks();
});

describe("a live check with the judge code", () => {
  it("dresses one of our people in the test shirt and then the product, on a site that keeps shopper try-ons off", async () => {
    const s = setup();
    expect(s.app.tries.available).toBe(false);
    const { audit } = await started(s.app);
    expect(audit).toMatchObject({ mode: "live", personIds: ["p1"], productIds: ["halfmoon-logo-tee"] });
    expect(audit.id).toMatch(/^judge-[a-f0-9]{18}$/);
    expect(s.fake.createCalls).toBe(0);

    const done = await finished(s, audit.id);
    expect(done.runs.map((r) => [r.garment.kind, r.state.status])).toEqual([["test-shirt", "done"], ["product", "done"]]);
    expect(s.fake.charged).toBe(2);
    const image = done.runs.filter(isDone)[1]!;
    expect(image.state.source.mode).toBe("live");
    const picture = await getImage(s.app)(new Request(`http://${HOST}/`), Promise.resolve({ hash: image.state.image }));
    expect(picture.status).toBe(200);
  });

  it("takes the code however it is typed", async () => {
    const { app } = setup();
    expect((await start(app, { code: " k7mf 29qx bt4h " })).status).toBe(201);
  });

  it("refuses a wrong or missing code before anything is sent, and never repeats what was typed", async () => {
    const { app, fake } = setup();
    const wrong = await errorOf(await start(app, { code: "K7MF-29QX-BT4J" }));
    expect(wrong).toMatchObject({ status: 403, code: "wrong-code" });
    expect(wrong.message).not.toContain("BT4J");
    expect((await start(app, { code: undefined })).status).toBe(400);
    expect((await start(app, { code: "" })).status).toBe(403);
    expect(fake.createCalls).toBe(0);
  });

  it.each<[string, Record<string, string | undefined>]>([
    ["no code is set", { LIVE_CHECK_CODE: undefined }],
    ["the code is short enough to guess", { LIVE_CHECK_CODE: "judge-2026" }],
    ["live try-ons are off", { LIVE_TRYON_ENABLED: "no" }],
    ["there is no key", { CLOTHSY_API_KEY: "" }],
    ["there is no budget", { LIVE_CREDIT_BUDGET: "" }],
  ])("is not offered when %s", async (_why, change) => {
    const { app, fake } = setup(change);
    expect(app.judges.offered).toBe(false);
    expect(await errorOf(await start(app, { code: change.LIVE_CHECK_CODE ?? CODE }))).toMatchObject({ status: 503, code: "live-off" });
    expect(fake.createCalls).toBe(0);
  });

  it("takes one or two of our products on exactly one of our people", async () => {
    const { app } = setup();
    for (const change of [
      { personIds: ["p1", "p2"] }, { personIds: ["m1"] }, { personIds: ["own-me"] }, { personIds: [] },
      { productIds: [] }, { productIds: ["halfmoon-logo-tee", "halfmoon-logo-tee"] }, { productIds: ["nothing-we-sell"] },
      { productIds: ["halfmoon-logo-tee", "harbor-stripe-tee", "orchard-check-top"] },
    ]) expect((await start(app, change)).status, JSON.stringify(change)).toBe(400);
    expect((await start(app, { productIds: ["halfmoon-logo-tee", "harbor-stripe-tee"] })).status).toBe(201);
  });
});

describe("the credits judges can use", () => {
  it("never pays for the same try-on twice, and a repeat costs nothing of the day", async () => {
    const s = setup();
    await finished(s, (await started(s.app)).audit.id);
    expect(await s.app.judges.left()).toBe(JUDGE_DAILY_CREDITS - 2);
    const again = await finished(s, (await started(s.app)).audit.id);
    expect(again.runs.every(isDone)).toBe(true);
    expect(s.fake.charged).toBe(2);
    expect(await s.app.judges.left()).toBe(JUDGE_DAILY_CREDITS - 2);
  });

  it("stops at the day's share and opens again the next day", async () => {
    const s = setup();
    for (const person of ["p1", "p2", "p3", "p4"]) await finished(s, (await started(s.app, { personIds: [person] })).audit.id);
    expect(s.fake.charged).toBe(JUDGE_DAILY_CREDITS);
    const refused = await errorOf(await start(s.app, { personIds: ["p5"] }));
    expect(refused).toMatchObject({ status: 409, code: "live-off" });
    expect(refused.message).toMatch(/tomorrow/);
    s.clock.at += 24 * 3_600_000;
    expect((await start(s.app, { personIds: ["p5"] })).status).toBe(201);
  });

  it("never goes past the budget, whatever the day allows", async () => {
    const s = setup({ LIVE_CREDIT_BUDGET: "3" });
    await finished(s, (await started(s.app)).audit.id);
    expect(await s.app.judges.left()).toBe(1);
    expect(await errorOf(await start(s.app, { personIds: ["p2"] }))).toMatchObject({ status: 409, code: "live-off" });
    expect(s.fake.charged).toBe(2);
  });

  it("two checks that both fit when they start still cannot pass the budget together", async () => {
    const s = setup({ LIVE_CREDIT_BUDGET: "3" });
    const [one, two] = [await started(s.app), await started(s.app, { personIds: ["p2"] })];
    await finished(s, one.audit.id);
    const late = await finished(s, two.audit.id);
    expect(s.fake.charged).toBe(3);
    expect(late.runs.some((r) => r.state.status === "failed" && r.state.failure.kind === "budget-blocked")).toBe(true);
  });
});

describe("driving a judge check from the page", () => {
  it("asks Clothsy at most once per few seconds, however many pages are open", async () => {
    const s = setup();
    s.fake.pollsUntilDone = 50;
    const { audit } = await started(s.app);
    await step(s, audit.id);
    await step(s, audit.id);
    const before = s.fake.pollTimes.length;
    for (let i = 0; i < 5; i++) await advanceAudit(s.app)(request(`/api/audits/${audit.id}/advance`), Promise.resolve({ id: audit.id }));
    expect(s.fake.pollTimes.length).toBe(before);
    await step(s, audit.id);
    expect(s.fake.pollTimes.length).toBe(before + 1);
  });

  it("never drives a check that was started from the command line", async () => {
    const s = setup();
    const own = await s.app.engine.create({ id: "live-0123456789abcdef0123", name: "Paid", mode: "live", productIds: ["halfmoon-logo-tee"], personIds: ["p1"] });
    expect((await step(s, own.id)).runs.every((r) => r.state.status === "queued")).toBe(true);
    await s.app.engine.advance(own.id);
    expect(s.fake.createCalls).toBe(0);
  });

  it("lets the browser that started it try a failed picture again, within the day's share", async () => {
    const s = setup();
    s.fake.failCreates = { status: 429, text: "slow down" };
    const { audit, cookie } = await started(s.app);
    const failed = await finished(s, audit.id);
    const run = failed.runs[0]!;
    expect(run.state).toMatchObject({ status: "failed", failure: { retryable: true } });
    s.fake.failCreates = null;
    const again = (who: string): Promise<Response> => retryRun(s.app)(request(`/api/audits/${audit.id}/runs/${run.id}/retry`, undefined, who), Promise.resolve({ id: audit.id, run: run.id }));
    expect((await again("")).status).toBe(403);
    expect((await again(cookie)).status).toBe(200);
    expect((await finished(s, audit.id)).runs[0]!.state.status).toBe("done");
    expect(s.fake.charged).toBe(1);
  });

  it("does not put a failed picture back when the credits are gone", async () => {
    const s = setup({ LIVE_CREDIT_BUDGET: "2" });
    s.fake.failCreates = { status: 429, text: "slow down" };
    const first = await started(s.app);
    const failed = await finished(s, first.audit.id);
    s.fake.failCreates = null;
    await finished(s, (await started(s.app, { personIds: ["p2"] })).audit.id);
    const run = failed.runs[0]!;
    const res = await retryRun(s.app)(request(`/api/audits/${first.audit.id}/runs/${run.id}/retry`, undefined, first.cookie), Promise.resolve({ id: first.audit.id, run: run.id }));
    expect(await errorOf(res)).toMatchObject({ status: 409, code: "live-off" });
    expect(s.fake.charged).toBe(2);
  });
});

describe("a check whose page was closed", () => {
  it("is handed to the host, which finishes it with no page open", async () => {
    const s = setup();
    const { audit } = await started(s.app);
    expect(s.handedOver).toEqual([audit.id]);
    await start(s.app, { code: "not-the-code-at-all" });
    expect(s.handedOver).toHaveLength(1);
  });

  it("is handed over again when a failed picture is tried again", async () => {
    const s = setup();
    s.fake.failCreates = { status: 429, text: "slow down" };
    const { audit, cookie } = await started(s.app);
    const run = (await finished(s, audit.id)).runs[0]!;
    s.fake.failCreates = null;
    await retryRun(s.app)(request(`/api/audits/${audit.id}/runs/${run.id}/retry`, undefined, cookie), Promise.resolve({ id: audit.id, run: run.id }));
    expect(s.handedOver).toEqual([audit.id, audit.id]);
  });

  it("cannot be deleted while Clothsy is still making a picture, because nobody would collect that picture", async () => {
    const s = setup();
    s.fake.pollsUntilDone = 3;
    const { audit, cookie } = await started(s.app);
    const remove = (): Promise<Response> =>
      deleteAudit(s.app)(new Request(`http://${HOST}/api/audits/${audit.id}`, { method: "DELETE", headers: { host: HOST, cookie } }), Promise.resolve({ id: audit.id }));
    await step(s, audit.id);
    const refused = await errorOf(await remove());
    expect(refused).toMatchObject({ status: 409, code: "conflict" });
    expect(refused.message).toMatch(/still making/);
    await finished(s, audit.id);
    expect((await remove()).status).toBe(204);
    // The paid pictures stay, so the next judge who picks the same gets them for free.
    await finished(s, (await started(s.app)).audit.id);
    expect(s.fake.charged).toBe(2);
  });
});

it("says so when too few credits are left for a check, not that all are gone", async () => {
  const s = setup({ LIVE_CREDIT_BUDGET: "3" });
  await finished(s, (await started(s.app)).audit.id);
  expect((await errorOf(await start(s.app, { personIds: ["p2"] }))).message).toMatch(/used up, or too few are left for this check/);
});
