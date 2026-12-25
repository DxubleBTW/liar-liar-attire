/** Audits: create, read, run, retry a run, delete, decide by hand and export. The sample audits can be read and exported only. */
import { randomBytes } from "node:crypto";
import type { z } from "zod";
import { PRODUCTS } from "@/catalog/products";
import { cell, exportRows, leadRun, sameKind } from "@/core/audit";
import type { ShirtVersion } from "@/core/shirt/design";
import { AuditSchema, cellKey, type Audit, type Run } from "@/core/domain";
import { auditToJson, rowsToCsv } from "@/core/export";
import { personName, SAMPLE_PEOPLE, SENT_PEOPLE } from "@/core/people";
import { isJudgeCheck, NewAuditSchema, OverrideInputSchema } from "@/shared/api";
import type { App } from "@/server/app";
import { editCookie } from "@/server/audit-keys";
import { AuditMissing, newRuns, RunMissing, RunNotRetryable, type NewAudit } from "@/server/engine";
import {
  apiError, badRequest, clientKey, decodeParam, guarded, json, limit, MESSAGES, noContent, notFound, readJson, safeFileName, wrongOrigin,
} from "@/server/http";
import type { ReplaySummary } from "@/server/replay-pack";
import { isName } from "@/server/store/memory-store";

/** How long one advance call works before it replies. */
export const ADVANCE_MS = 4_000;

/** Audit ids end up in file names, so they must pass the store's name rule as well as the schema. */
export const isAuditId = (id: string): boolean => AuditSchema.shape.id.safeParse(id).success && isName(id);

export const findAudit = async (app: App, id: string): Promise<Audit | null> => app.sampleAudit(id) ?? (await app.engine.get(id));

const unique = (ids: readonly string[]): boolean => new Set(ids).size === ids.length;
type NewAuditBody = z.output<typeof NewAuditSchema>;
const isProduct = (id: string): boolean => PRODUCTS.some((p) => p.id === id);
const isSamplePerson = (id: string): boolean => SAMPLE_PEOPLE.some((p) => p.id === id);
const productName = (id: string): string => PRODUCTS.find((p) => p.id === id)?.name ?? id;

const badId = (): Response => badRequest("That audit address is not valid.");
const noAudit = (): Response => notFound("We could not find that audit. It may have been deleted.");
const readOnly = (): Response => apiError(409, "conflict", MESSAGES.sampleReadOnly);
const noCell = (): Response => notFound("That product and person are not part of this audit.");

export const createAudit = (app: App) => (request: Request): Promise<Response> =>
  guarded("POST /api/audits", async () => {
    const origin = wrongOrigin(request);
    if (origin) return origin;
    const limited = limit(app.limits.audits, clientKey(request, app.trustProxy));
    if (limited) return limited;
    const body = await readJson(request, NewAuditSchema);
    if (!body.ok) return body.reply;
    const input = body.value;
    if (!unique(input.productIds) || !input.productIds.every(isProduct)) return badRequest("Please pick products from this shop's catalog, each one once.");
    if (input.mode === "live") return startJudgeCheck(app, request, input);
    let shirtVersion: ShirtVersion | undefined;
    if (input.mode === "simulated") {
      if (!unique(input.personIds) || !input.personIds.every(isSamplePerson)) return badRequest("A simulated check can use the people in the sample set only, each one once.");
    } else {
      const saved = await app.replay.summary();
      const refused = replayRefusal(saved, input);
      if (refused) return refused;
      shirtVersion = saved?.shirtVersion;
    }
    if (input.baselineId !== null) {
      const baseline = isAuditId(input.baselineId) ? await findAudit(app, input.baselineId) : null;
      if (!baseline) return badRequest("We could not find the earlier audit to compare with.");
      if (!sameKind(baseline, input)) return badRequest("Only checks of the same kind can be compared. A simulated check says nothing about real results.");
    }
    const audit = await app.engine.create({
      name: input.name, mode: input.mode, ...(input.mode === "simulated" ? { scenario: input.scenario } : {}), productIds: input.productIds, personIds: input.personIds,
      repeats: input.repeats, control: input.control, baselineId: input.baselineId, ...(shirtVersion ? { shirtVersion } : {}),
    });
    return created(app, request, audit);
  });

const created = async (app: App, request: Request, audit: Audit): Promise<Response> =>
  json({ audit }, 201, { "set-cookie": editCookie(request, audit.id, await app.auditKeys.issue(audit.id)) });

/** Real try-ons on one of our own test photos. Nothing is sent yet: the first advance call starts them. */
async function startJudgeCheck(app: App, request: Request, input: Extract<NewAuditBody, { mode: "live" }>): Promise<Response> {
  if (!app.judges.offered) return apiError(503, "live-off", "Live try-ons are turned off here.");
  if (!app.judges.fits(input.code)) return apiError(403, "wrong-code", "That judge code does not fit. Check it and try again.");
  if (!input.personIds.every((id) => SENT_PEOPLE.some((p) => p.id === id))) return badRequest("Please pick one of the people on the page.");
  const plan: NewAudit = { id: `judge-${randomBytes(9).toString("hex")}`, name: input.name, mode: "live", productIds: input.productIds, personIds: input.personIds };
  const refused = await creditRefusal(app, newRuns(plan));
  if (refused) return refused;
  const audit = await app.engine.create(plan);
  await app.finishLater(audit.id);
  return created(app, request, audit);
}

/** Sets credits aside for what is not paid yet, or says why these runs cannot start. */
async function creditRefusal(app: App, runs: readonly Run[]): Promise<Response | null> {
  switch (await app.judges.allow(runs)) {
    case "yes": return null;
    case "not-today": return apiError(409, "live-off", "Today's live try-ons are used up, or too few are left for this check. Pick fewer products or come back tomorrow.");
    case "used-up": return apiError(409, "live-off", "The credits for live try-ons on this site are used up, or too few are left for this check. The saved Clothsy results are still free to play back.");
  }
}

/**
 * A replay audit may only ask for what the pack holds, so every run plays back a saved result. No new photo is
 * sent anywhere for it.
 */
function replayRefusal(saved: ReplaySummary | null, input: Extract<NewAuditBody, { mode: "replay" }>): Response | null {
  if (!unique(input.personIds)) return badRequest("Please pick each person once.");
  const held = saved !== null && input.productIds.every((id) => saved.productIds.includes(id)) && input.personIds.every((id) => saved.personIds.includes(id));
  if (!saved || !held) return badRequest("Those saved results are not in this installation.");
  if (input.repeats > saved.repeats) return badRequest(`The saved results hold at most ${saved.repeats} ${saved.repeats === 1 ? "try" : "tries"} per product and person.`);
  if (input.control) return badRequest("The saved results have no plain white shirt. Leave it out of this check.");
  return null;
}

type IdParams = { id: string };

const NOT_YOURS = "Only the browser that started this check can change it. You can read and download everything.";
const notYours = async (app: App, request: Request, id: string): Promise<Response | null> =>
  (await app.auditKeys.mayEdit(id, request.headers.get("cookie"))) ? null : apiError(403, "read-only", NOT_YOURS);

/** Opens editing in this browser. Paid checks start on the command line, which prints this link once. */
export const unlockAudit = (app: App) => (request: Request, params: Promise<IdParams>): Promise<Response> =>
  guarded("GET /api/audits/[id]/unlock", async () => {
    const { id } = await params;
    if (!isAuditId(id)) return badId();
    const key = new URL(request.url).searchParams.get("key") ?? "";
    const own = await app.auditKeys.exchange(id, key);
    if (own === null) return apiError(403, "read-only", "This unlock link was used already or does not fit this check. Run the same live-check command again for a new one.");
    return new Response(null, {
      status: 303,
      headers: { location: `/audits/${id}`, "set-cookie": editCookie(request, id, own), "cache-control": "no-store", "referrer-policy": "no-referrer" },
    });
  });

export const getAudit = (app: App) => (_request: Request, params: Promise<IdParams>): Promise<Response> =>
  guarded("GET /api/audits/[id]", async () => {
    const { id } = await params;
    if (!isAuditId(id)) return badId();
    const audit = await findAudit(app, id);
    return audit ? json({ audit }) : noAudit();
  });

export const deleteAudit = (app: App) => (request: Request, params: Promise<IdParams>): Promise<Response> =>
  guarded("DELETE /api/audits/[id]", async () => {
    const origin = wrongOrigin(request);
    if (origin) return origin;
    const { id } = await params;
    if (!isAuditId(id)) return badId();
    if (app.sampleAudit(id)) return readOnly();
    // Deleting twice is fine: the second time there is nothing left to protect.
    const audit = await app.engine.get(id);
    if (!audit) return noContent();
    const refused = await notYours(app, request, id);
    if (refused) return refused;
    // Clothsy deletes a picture nobody collected. The next judge who picks the same could then never see it.
    if (isJudgeCheck(id) && app.judges.offered && audit.runs.some((r) => r.state.status === "running")) {
      return apiError(409, "conflict", "Clothsy is still making a picture for this check. You can delete it once that is done.");
    }
    await app.engine.remove(id);
    await app.auditKeys.forget(id);
    return noContent();
  });

export const advanceAudit = (app: App) => (request: Request, params: Promise<IdParams>): Promise<Response> =>
  guarded("POST /api/audits/[id]/advance", async () => {
    const origin = wrongOrigin(request);
    if (origin) return origin;
    const limited = limit(app.limits.advance, clientKey(request, app.trustProxy));
    if (limited) return limited;
    const { id } = await params;
    if (!isAuditId(id)) return badId();
    if (app.sampleAudit(id)) return readOnly();
    try {
      // A page drives a judge check, a step at a time. Other live checks belong to the command line, so it only watches.
      const watched = await app.engine.get(id);
      const drives = watched?.mode !== "live" || (isJudgeCheck(id) && app.judges.offered && app.limits.judgeSteps.take(id).ok);
      if (!drives) return json({ audit: watched });
      return json({ audit: await app.engine.advance(id, ADVANCE_MS) });
    } catch (error) {
      if (error instanceof AuditMissing) return noAudit();
      throw error;
    }
  });

type RunParams = { id: string; run: string };

/** Puts one failed run back in the queue when its failure can be retried. A paid run resumes its own try-on. */
export const retryRun = (app: App) => (request: Request, params: Promise<RunParams>): Promise<Response> =>
  guarded("POST /api/audits/[id]/runs/[run]/retry", async () => {
    const origin = wrongOrigin(request);
    if (origin) return origin;
    const limited = limit(app.limits.advance, clientKey(request, app.trustProxy));
    if (limited) return limited;
    const { id, run } = await params;
    if (!isAuditId(id)) return badId();
    if (app.sampleAudit(id)) return readOnly();
    const audit = await app.engine.get(id);
    if (!audit) return noAudit();
    const refused = await notYours(app, request, id);
    if (refused) return refused;
    const runId = decodeParam(run);
    if (audit.mode === "live") {
      // Another try can cost a credit, and only the command line shows the price and asks first.
      if (!isJudgeCheck(id) || !app.judges.offered) return apiError(409, "conflict", "Paid try-ons are tried again from the command line, where the price is shown first.");
      const spent = await creditRefusal(app, audit.runs.filter((r) => r.id === runId && r.state.status === "failed" && r.state.failure.retryable));
      if (spent) return spent;
    }
    try {
      const queued = await app.engine.retry(id, runId);
      if (isJudgeCheck(id)) await app.finishLater(id);
      return json({ audit: queued });
    } catch (error) {
      if (error instanceof AuditMissing) return noAudit();
      if (error instanceof RunMissing) return notFound("That try-on is not part of this audit.");
      if (error instanceof RunNotRetryable) return apiError(409, "conflict", "This try-on cannot be tried again. Only a failed try-on that can be retried goes back in the queue.");
      throw error;
    }
  });

type OverrideParams = { id: string; key: string };

/** Checks shared by setting and clearing an override. Returns the audit and cell key, or the reply to send. */
async function overrideTarget(app: App, request: Request, params: Promise<OverrideParams>): Promise<{ id: string; audit: Audit; key: string } | Response> {
  const origin = wrongOrigin(request);
  if (origin) return origin;
  const { id, key: rawKey } = await params;
  if (!isAuditId(id)) return badId();
  if (app.sampleAudit(id)) return readOnly();
  const audit = await app.engine.get(id);
  if (!audit) return noAudit();
  const refused = await notYours(app, request, id);
  if (refused) return refused;
  const key = decodeParam(rawKey);
  const cells = audit.productIds.flatMap((productId) => audit.personIds.map((personId) => cellKey(productId, personId)));
  return cells.includes(key) ? { id, audit, key } : noCell();
}

const missingAsNotFound = async (work: () => Promise<Audit>): Promise<Response> => {
  try {
    return json({ audit: await work() });
  } catch (error) {
    if (error instanceof AuditMissing) return noAudit();
    throw error;
  }
};

export const putOverride = (app: App) => (request: Request, params: Promise<OverrideParams>): Promise<Response> =>
  guarded("PUT /api/audits/[id]/overrides/[key]", async () => {
    const target = await overrideTarget(app, request, params);
    if (target instanceof Response) return target;
    const body = await readJson(request, OverrideInputSchema);
    if (!body.ok) return body.reply;
    // Nobody can approve a picture that does not exist yet. Holding a preview back is always allowed.
    const [productId = "", personId = ""] = target.key.split("~");
    const pair = cell(target.audit, productId, personId);
    if (body.value.verdict !== "check" && (pair.decision === null || leadRun(target.audit, pair) === null)) {
      return apiError(409, "conflict", "This preview has not finished or never arrived, so it cannot be approved.");
    }
    return missingAsNotFound(() => app.engine.override(target.id, target.key, body.value));
  });

export const deleteOverride = (app: App) => (request: Request, params: Promise<OverrideParams>): Promise<Response> =>
  guarded("DELETE /api/audits/[id]/overrides/[key]", async () => {
    const target = await overrideTarget(app, request, params);
    if (target instanceof Response) return target;
    return missingAsNotFound(() => app.engine.override(target.id, target.key, null));
  });

export const exportAudit = (app: App) => (request: Request, params: Promise<IdParams>): Promise<Response> =>
  guarded("GET /api/audits/[id]/export", async () => {
    const { id } = await params;
    if (!isAuditId(id)) return badId();
    const format = new URL(request.url).searchParams.get("format") ?? "csv";
    if (format !== "csv" && format !== "json") return badRequest("Choose csv or json for the export.");
    const audit = await findAudit(app, id);
    if (!audit) return noAudit();
    const rows = exportRows(audit, { product: productName, person: personName });
    const body = format === "csv" ? rowsToCsv(rows) : auditToJson(audit, rows, app.now().toISOString());
    return new Response(body, {
      status: 200,
      headers: {
        "content-type": format === "csv" ? "text/csv; charset=utf-8" : "application/json; charset=utf-8",
        "content-disposition": `attachment; filename="${safeFileName(`liar-liar-attire-${audit.id}.${format}`)}"`,
        "cache-control": "no-store",
        "x-content-type-options": "nosniff",
      },
    });
  });
