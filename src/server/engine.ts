/**
 * Runs audits. An audit is a list of try-ons that move from queued to done, a few per call, so a page can drive a
 * long audit with short requests and a closed tab loses nothing.
 */
import { randomBytes } from "node:crypto";
import { AuditSchema, isDone, type Audit, type ContentHash, type GarmentRef, type Mode, type Override, type Reading, type Run, type RunState } from "@/core/domain";
import { shirtRun } from "@/core/audit";
import { THRESHOLDS_VERSION } from "@/core/detector/thresholds";
import { createDesign, type DesignId, type ShirtVersion } from "@/core/shirt/design";
import type { CreditPurpose, TryOnProgress, TryOnProvider } from "./contracts";
import { garmentInput, titleOf } from "./garments";
import { imagesInLedger } from "./ledger";
import { measure, type ShirtPicture } from "./measure";
import type { PhotoSource } from "./photos";
import { breathe } from "./platform";
import type { RoundedRequest } from "./providers/request-key";
import type { Store } from "./store/memory-store";

export interface EngineOptions {
  store: Store;
  photos: PhotoSource;
  provider: (audit: Audit) => TryOnProvider | null;
  purpose?: CreditPurpose;
  now?: () => Date;
  /** The recheck round. From round 2 on every try-on gets a new request key, so nothing is reused from earlier rounds. */
  round?: number;
}

export interface NewAudit {
  name: string;
  mode: Mode;
  productIds: readonly string[];
  personIds: readonly string[];
  designId?: DesignId;
  /** Which edition of the test shirt was sent. Old saved try-ons are read with the edition they wore. */
  shirtVersion?: ShirtVersion;
  /** Tries per product and person. More than one shows whether the engine agrees with itself. */
  repeats?: number;
  /** Adds the plain white shirt for each person. */
  control?: boolean;
  baselineId?: string | null;
  scenario?: "first" | "update";
  id?: string;
}

/** Paid try-ons in flight at once. Clothsy allows more, but this keeps a mistake small. */
const IN_FLIGHT = 4;
const COLLECTION = "audits";
/**
 * How long a run stays running through temporary problems with a paid try-on (our own patience running out, a
 * failed poll or download). After this it fails as retryable. Clothsy keeps a finished picture for 24 hours, so
 * a retry after this still collects the same try-on.
 */
export const TEMPORARY_LIMIT_MS = 30 * 60_000;
/**
 * The ticket of a run an advance call has claimed and is starting right now. The domain's running state needs a
 * string ticket, and no provider ever returns an empty one.
 */
const STARTING = "";
/** Longer than any start (two uploads and a create). */
const STARTING_STALE_MS = 10 * 60_000;

export class AuditMissing extends Error {}
export class RunMissing extends Error {}
export class RunNotRetryable extends Error {}

export interface Engine {
  create(input: NewAudit): Promise<Audit>;
  get(id: string): Promise<Audit | null>;
  /** Works until the time is up or nothing is left to do right now. */
  advance(id: string, forMs?: number): Promise<Audit>;
  /**
   * Puts a failed run whose failure is retryable back in the queue. A queued or running run is left as it is.
   * A paid run resumes its own try-on: the ledger still holds it and the Idempotency-Key is the same.
   */
  retry(id: string, runId: string): Promise<Audit>;
  override(id: string, key: string, choice: Omit<Override, "at"> | null): Promise<Audit>;
  remove(id: string): Promise<void>;
}

export function newRuns(input: NewAudit): Run[] {
  const run = (personId: string, garment: GarmentRef, repeat: number): Run => ({ id: `${personId}-${garment.id}-${repeat}`, personId, garment, repeat, state: { status: "queued" } });
  return input.personIds.flatMap((personId) => [
    run(personId, { kind: "test-shirt", id: input.designId ?? "blocks" }, 1),
    ...(input.control ? [run(personId, { kind: "control", id: "plain" }, 1)] : []),
    ...input.productIds.flatMap((id) => Array.from({ length: input.repeats ?? 1 }, (_, i) => run(personId, { kind: "product", id }, i + 1))),
  ]);
}

export function createEngine({ store, photos, provider, purpose = "demo", now = () => new Date(), round }: EngineOptions): Engine {
  const load = async (id: string): Promise<Audit | null> => {
    const raw = await store.records.read(COLLECTION, id);
    return raw === null ? null : AuditSchema.parse(raw);
  };
  const change = (id: string, edit: (audit: Audit) => Audit): Promise<Audit> =>
    store.records.update(COLLECTION, id, (current) => {
      if (current === null) throw new AuditMissing(`No audit ${id}`);
      return AuditSchema.parse(edit(AuditSchema.parse(current)));
    });
  const setRun = (id: string, runId: string, state: RunState): Promise<Audit> =>
    change(id, (audit) => ({ ...audit, runs: audit.runs.map((r) => (r.id === runId && r.state.status !== "done" ? { ...r, state } : r)) }));

  async function shirtPicture(audit: Audit, personId: string): Promise<ShirtPicture | null> {
    const run = shirtRun(audit, personId);
    const blob = run && (await store.blobs.get(run.state.image));
    return run && blob ? { hash: run.state.image, bytes: blob.bytes, designId: run.garment.id as DesignId, reading: run.state.reading } : null;
  }

  async function record(audit: Audit, run: Run, startedAt: string, progress: TryOnProgress): Promise<Audit> {
    if (progress.status === "pending") return setRun(audit.id, run.id, { status: "running", startedAt, ticket: progress.ticket });
    const { outcome } = progress;
    const finishedAt = now().toISOString();
    if (outcome.status === "failed") {
      // Paid and maybe still finishing: keep the ticket so a later check collects it, up to the limit.
      const { ticket } = outcome;
      const withinLimit = now().getTime() - Date.parse(startedAt) <= TEMPORARY_LIMIT_MS;
      if (ticket !== undefined && outcome.failure.retryable && withinLimit) {
        return setRun(audit.id, run.id, { status: "running", startedAt, ticket });
      }
      // Past the limit the failure is still retryable, and retry() resumes the same paid try-on.
      return setRun(audit.id, run.id, { status: "failed", finishedAt, failure: outcome.failure });
    }
    const image = await store.blobs.put(outcome.bytes, outcome.mime);
    const photo = await photos.photo(run.personId);
    if (!photo) return setRun(audit.id, run.id, { status: "failed", finishedAt, failure: noPhoto });
    const shirt = await shirtPicture(audit, run.personId);
    let reading: Reading;
    try {
      reading = await measure(run.garment, outcome.bytes, photo.bytes, shirt, audit.shirt.version);
    } catch (error) {
      // One picture that will not open must not stop the rest of the check. The original bytes stay in the store.
      console.error(`Could not measure run ${run.id} of audit ${audit.id}`, error);
      return setRun(audit.id, run.id, { status: "failed", finishedAt, failure: { ...unreadable, creditSpent: outcome.source.mode === "live" } });
    }
    return setRun(audit.id, run.id, { status: "done", startedAt, finishedAt, latencyMs: outcome.latencyMs, image, source: outcome.source, reading });
  }

  async function begin(audit: Audit, run: Run, engine: TryOnProvider, startedAt: string): Promise<Audit> {
    try {
      const photo = await photos.photo(run.personId);
      if (!photo) return setRun(audit.id, run.id, { status: "failed", finishedAt: startedAt, failure: noPhoto });
      const garmentImage = await garmentInput(run.garment, audit.shirt.version);
      const request: RoundedRequest = { personId: run.personId, garment: run.garment, repeat: run.repeat, person: photo, garmentImage, title: titleOf(run.garment, audit.shirt.version), purpose, ...(round === undefined ? {} : { round }) };
      const progress = await engine.start(request);
      return await record(audit, run, startedAt, progress);
    } catch (error) {
      try {
        await unclaim(audit.id, run.id, startedAt);
      } catch {
        // The first error is the one to report. A claim left behind goes stale and the run is started again.
      }
      throw error;
    }
  }

  /**
   * Two advance calls on one audit (two tabs, or two processes on one store) must not start the same run twice.
   * A run is claimed in one atomic update before start() is called: it becomes running with the STARTING ticket,
   * so every other call sees it as running and leaves it alone. A claim older than STARTING_STALE_MS belongs to a
   * call that died mid-start, so it may be claimed again; a paid run then resumes through the ledger.
   */
  const staleClaim = (run: Run): boolean =>
    run.state.status === "running" && run.state.ticket === STARTING && now().getTime() - Date.parse(run.state.startedAt) > STARTING_STALE_MS;
  const inFlight = (run: Run): boolean => run.state.status === "running" && !staleClaim(run);

  /** Products wait for the test shirt on the same person, because it is the ruler they are measured with. */
  const ready = (audit: Audit, run: Run): boolean =>
    (run.state.status === "queued" || staleClaim(run)) &&
    (run.garment.kind === "test-shirt" || !audit.runs.some((r) => r.personId === run.personId && r.garment.kind === "test-shirt" && (r.state.status === "queued" || r.state.status === "running")));

  /** Claims the run for this call if it is still ready on the stored audit. startedAt is unset when another call got it first. */
  async function claim(id: string, runId: string): Promise<{ audit: Audit; startedAt: string | undefined }> {
    let startedAt: string | undefined;
    const audit = await change(id, (stored) => {
      const run = stored.runs.find((r) => r.id === runId);
      if (!run || !ready(stored, run) || stored.runs.filter(inFlight).length >= IN_FLIGHT) return stored;
      const at = now().toISOString();
      startedAt = at;
      return { ...stored, runs: stored.runs.map((r) => (r.id === runId ? { ...r, state: { status: "running", startedAt: at, ticket: STARTING } } : r)) };
    });
    return { audit, startedAt };
  }

  /** Gives a claim back after start() threw, so the next advance can try the run again at once. */
  const unclaim = (id: string, runId: string, startedAt: string): Promise<Audit> =>
    change(id, (audit) => ({
      ...audit,
      runs: audit.runs.map((r) =>
        r.id === runId && r.state.status === "running" && r.state.ticket === STARTING && r.state.startedAt === startedAt ? { ...r, state: { status: "queued" } } : r,
      ),
    }));

  return {
    async create(input) {
      const design = createDesign(input.designId ?? "blocks", undefined, input.shirtVersion);
      const audit: Audit = AuditSchema.parse({
        schema: 1, id: input.id ?? `audit-${randomBytes(9).toString("hex")}`, name: input.name, createdAt: now().toISOString(), mode: input.mode, ...(input.scenario ? { scenario: input.scenario } : {}),
        shirt: { id: design.id, version: design.version, seed: design.seed }, thresholdsVersion: THRESHOLDS_VERSION,
        productIds: [...input.productIds], personIds: [...input.personIds], runs: newRuns(input), overrides: {}, baselineId: input.baselineId ?? null,
      });
      await store.records.write(COLLECTION, audit.id, audit);
      return audit;
    },
    get: load,
    async advance(id, forMs = 6000) {
      const until = Date.now() + forMs;
      let audit = await load(id);
      if (!audit) throw new AuditMissing(`No audit ${id}`);
      const engine = provider(audit);
      if (!engine) {
        const finishedAt = now().toISOString();
        return change(id, (a) => ({ ...a, runs: a.runs.map((r) => (r.state.status === "queued" ? { ...r, state: { status: "failed", finishedAt, failure: notConfigured } } : r)) }));
      }
      for (const run of audit.runs) {
        // A STARTING run is being started by another call and has no ticket to check yet.
        if (run.state.status !== "running" || run.state.ticket === STARTING || Date.now() > until) continue;
        audit = await record(audit, run, run.state.startedAt, await engine.check(run.state.ticket));
      }
      while (Date.now() < until) {
        const current: Audit = audit;
        const next = current.runs.find((r) => ready(current, r));
        if (!next || current.runs.filter(inFlight).length >= IN_FLIGHT) break;
        const claimed = await claim(id, next.id);
        audit = claimed.audit;
        // Another call claimed it first. Look again at the stored audit, where it is no longer ready.
        if (claimed.startedAt === undefined) continue;
        audit = await begin(audit, next, engine, claimed.startedAt);
        await breathe();
      }
      return audit;
    },
    retry: (id, runId) =>
      change(id, (audit) => {
        const run = audit.runs.find((r) => r.id === runId);
        if (!run) throw new RunMissing(`No run ${runId} in audit ${id}`);
        if (run.state.status === "queued" || run.state.status === "running") return audit;
        if (run.state.status === "done" || !run.state.failure.retryable) throw new RunNotRetryable(`Run ${runId} cannot be retried.`);
        return { ...audit, runs: audit.runs.map((r) => (r.id === runId ? { ...r, state: { status: "queued" } } : r)) };
      }),
    override: (id, key, choice) =>
      change(id, (audit) => {
        const { [key]: _old, ...others } = audit.overrides;
        return { ...audit, overrides: choice ? { ...others, [key]: { ...choice, at: now().toISOString() } } : others };
      }),
    async remove(id) {
      const audit = await load(id);
      if (!audit) return;
      // Worked out before anything is deleted, so a failure here leaves the audit and its pictures as they were.
      const inUse = await picturesInUse(store, id);
      await store.records.delete(COLLECTION, id);
      if (inUse === null) return;
      const own = new Set(audit.runs.filter(isDone).map((run) => run.state.image));
      for (const image of own) if (!inUse.has(image)) await store.blobs.delete(image);
    },
  };
}

/**
 * Pictures are stored by content hash, so one picture can belong to several audits, and the credit ledger keeps
 * paid results for the next identical request. Returns every picture the ledger or another audit points to, or null
 * when another audit cannot be read, in which case no picture is deleted on a guess.
 */
async function picturesInUse(store: Store, exceptId: string): Promise<Set<ContentHash> | null> {
  const used = await imagesInLedger(store.records);
  for (const other of await store.records.list(COLLECTION)) {
    if (other === exceptId) continue;
    const raw = await store.records.read(COLLECTION, other);
    if (raw === null) continue;
    const parsed = AuditSchema.safeParse(raw);
    if (!parsed.success) return null;
    for (const run of parsed.data.runs.filter(isDone)) used.add(run.state.image);
  }
  return used;
}

const noPhoto = { kind: "bad-image", message: "The photo for this person is no longer here.", retryable: false, creditSpent: false } as const;
const unreadable = { kind: "bad-image", message: "The try-on picture that came back could not be read, so nothing was checked.", retryable: false } as const;
const notConfigured = { kind: "not-configured", message: "No try-on key is set up here, so nothing was sent and nothing was spent.", retryable: false, creditSpent: false } as const;
