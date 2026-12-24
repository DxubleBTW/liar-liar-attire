/**
 * Runs audits. An audit is a list of try-ons that move from queued to done, a few per call, so a page can drive a
 * long audit with short requests and a closed tab loses nothing.
 */
import { randomBytes } from "node:crypto";
import { AuditSchema, isDone, type Audit, type GarmentRef, type Mode, type Override, type Run, type RunState } from "@/core/domain";
import { shirtRun } from "@/core/audit";
import { THRESHOLDS_VERSION } from "@/core/detector/thresholds";
import { createDesign, SHIRT_VERSION, type DesignId } from "@/core/shirt/design";
import type { CreditPurpose, TryOnProgress, TryOnProvider } from "./contracts";
import { garmentInput, titleOf } from "./garments";
import { measure, type ShirtPicture } from "./measure";
import type { PhotoSource } from "./photos";
import type { Store } from "./store/memory-store";

export interface EngineOptions {
  store: Store;
  photos: PhotoSource;
  provider: (audit: Audit) => TryOnProvider | null;
  purpose?: CreditPurpose;
  now?: () => Date;
}

export interface NewAudit {
  name: string;
  mode: Mode;
  productIds: readonly string[];
  personIds: readonly string[];
  designId?: DesignId;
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

export class AuditMissing extends Error {}

export interface Engine {
  create(input: NewAudit): Promise<Audit>;
  get(id: string): Promise<Audit | null>;
  /** Works until the time is up or nothing is left to do right now. */
  advance(id: string, forMs?: number): Promise<Audit>;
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

export function createEngine({ store, photos, provider, purpose = "demo", now = () => new Date() }: EngineOptions): Engine {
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
    if (outcome.status === "failed") return setRun(audit.id, run.id, { status: "failed", finishedAt, failure: outcome.failure });
    const image = await store.blobs.put(outcome.bytes, outcome.mime);
    const photo = await photos.photo(run.personId);
    if (!photo) return setRun(audit.id, run.id, { status: "failed", finishedAt, failure: noPhoto });
    const reading = await measure(run.garment, outcome.bytes, photo.bytes, await shirtPicture(audit, run.personId));
    return setRun(audit.id, run.id, { status: "done", startedAt, finishedAt, latencyMs: outcome.latencyMs, image, source: outcome.source, reading });
  }

  async function begin(audit: Audit, run: Run, engine: TryOnProvider): Promise<Audit> {
    const startedAt = now().toISOString();
    const photo = await photos.photo(run.personId);
    if (!photo) return setRun(audit.id, run.id, { status: "failed", finishedAt: startedAt, failure: noPhoto });
    const garmentImage = await garmentInput(run.garment);
    return record(audit, run, startedAt, await engine.start({ personId: run.personId, garment: run.garment, repeat: run.repeat, person: photo, garmentImage, title: titleOf(run.garment), purpose }));
  }

  /** Products wait for the test shirt on the same person, because it is the ruler they are measured with. */
  const ready = (audit: Audit, run: Run): boolean =>
    run.state.status === "queued" && (run.garment.kind === "test-shirt" || !audit.runs.some((r) => r.personId === run.personId && r.garment.kind === "test-shirt" && (r.state.status === "queued" || r.state.status === "running")));

  return {
    async create(input) {
      const design = createDesign(input.designId ?? "blocks");
      const audit: Audit = AuditSchema.parse({
        schema: 1, id: input.id ?? `audit-${randomBytes(9).toString("hex")}`, name: input.name, createdAt: now().toISOString(), mode: input.mode, ...(input.scenario ? { scenario: input.scenario } : {}),
        shirt: { id: design.id, version: SHIRT_VERSION, seed: design.seed }, thresholdsVersion: THRESHOLDS_VERSION,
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
        if (run.state.status !== "running" || Date.now() > until) continue;
        audit = await record(audit, run, run.state.startedAt, await engine.check(run.state.ticket));
      }
      while (Date.now() < until) {
        const current: Audit = audit;
        const running = current.runs.filter((r) => r.state.status === "running").length;
        const next = current.runs.find((r) => ready(current, r));
        if (!next || running >= IN_FLIGHT) break;
        audit = await begin(current, next, engine);
      }
      return audit;
    },
    override: (id, key, choice) =>
      change(id, (audit) => {
        const { [key]: _old, ...others } = audit.overrides;
        return { ...audit, overrides: choice ? { ...others, [key]: { ...choice, at: now().toISOString() } } : others };
      }),
    async remove(id) {
      const audit = await load(id);
      if (!audit) return;
      await store.records.delete(COLLECTION, id);
      for (const run of audit.runs.filter(isDone)) await store.blobs.delete(run.state.image);
    },
  };
}

const noPhoto = { kind: "bad-image", message: "The photo for this person is no longer here.", retryable: false, creditSpent: false } as const;
const notConfigured = { kind: "not-configured", message: "No try-on key is set up here, so nothing was sent and nothing was spent.", retryable: false, creditSpent: false } as const;
