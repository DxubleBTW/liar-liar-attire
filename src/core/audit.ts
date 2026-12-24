/** Reads an audit: the product-by-person matrix, its speed, and what changed since the last one. Pure functions only. */
import { getProduct, PRODUCTS } from "@/catalog/products";
import { cellKey, isDone, PRODUCT_CHECKS, type Audit, type CheckId, type Decision, type DoneRun, type Finding, type Override, type Reading, type Run, type Verdict } from "./domain";
import type { ExportRow } from "./export";
import { median } from "./image/raster";
import { decide, isWorse } from "./verdict";

export interface MatrixCell {
  key: string;
  productId: string;
  personId: string;
  runs: Run[];
  /** Our decision. Null while the try-on is still queued or running. */
  decision: Decision | null;
  override: Override | null;
  /** An approval that no longer counts, because the pictures it was about are not finished or were made again. */
  setAside: Override | null;
  /** What counts: the human's call if there is one, otherwise ours. */
  final: Verdict | null;
}

export const readingsOf = (runs: readonly Run[]): Reading[] => runs.filter(isDone).map((r) => r.state.reading);

export function shirtRun(audit: Audit, personId: string): DoneRun | null {
  return audit.runs.filter(isDone).find((r) => r.personId === personId && r.garment.kind === "test-shirt") ?? null;
}

/** What must be known about a product before it can be safe. Only garments with an emblem need the emblem check. */
function checksFor(productId: string): readonly CheckId[] {
  const hasEmblem = PRODUCTS.some((p) => p.id === productId) && getProduct(productId).logo !== null;
  return PRODUCT_CHECKS.filter((check) => check !== "logo" || hasEmblem);
}

export function matrix(audit: Audit): MatrixCell[] {
  return audit.productIds.flatMap((productId) => audit.personIds.map((personId) => cell(audit, productId, personId)));
}

export function cell(audit: Audit, productId: string, personId: string): MatrixCell {
  const key = cellKey(productId, personId);
  const runs = audit.runs.filter((r) => r.garment.kind === "product" && r.garment.id === productId && r.personId === personId);
  const waiting = runs.length === 0 || runs.some((r) => r.state.status === "queued" || r.state.status === "running");
  const decision = waiting ? null : decide({ product: readingsOf(runs), shirt: shirtRun(audit, personId)?.state.reading ?? null, tries: runs.length, expect: checksFor(productId) });
  // A person may always hold a preview back. Approving one only counts for the finished pictures they looked at.
  const saved = audit.overrides[key] ?? null;
  const outdated = saved !== null && saved.verdict !== "check" && (waiting || !runs.some(isDone) || runs.some((r) => "finishedAt" in r.state && Date.parse(r.state.finishedAt) > Date.parse(saved.at)));
  const override = outdated ? null : saved;
  return { key, productId, personId, runs, decision, override, setAside: outdated ? saved : null, final: override?.verdict ?? decision?.verdict ?? null };
}

/** The finished try that best explains the verdict: the one that looks worst on its own. */
export function leadRun(audit: Audit, c: Pick<MatrixCell, "runs" | "personId" | "productId">): DoneRun | null {
  const shirt = shirtRun(audit, c.personId)?.state.reading ?? null;
  const verdictOf = (run: DoneRun): Verdict => decide({ product: [run.state.reading], shirt, expect: checksFor(c.productId) }).verdict;
  return c.runs.filter(isDone).reduce<DoneRun | null>((lead, run) => (lead === null || isWorse(verdictOf(run), verdictOf(lead)) ? run : lead), null);
}

export interface Progress { total: number; done: number; failed: number; waiting: number }
export function progress(audit: Audit): Progress {
  const done = audit.runs.filter((r) => r.state.status === "done").length;
  const failed = audit.runs.filter((r) => r.state.status === "failed").length;
  return { total: audit.runs.length, done, failed, waiting: audit.runs.length - done - failed };
}

/** When the engine really made the pictures. A replayed or reused picture can be older than the check. Null for simulated ones. */
export function capturedBetween(audit: Audit): { from: string; to: string } | null {
  const times = audit.runs.filter(isDone).flatMap((r) => (r.state.source.mode === "simulated" ? [] : [r.state.source.capturedAt])).sort((a, b) => Date.parse(a) - Date.parse(b));
  const [from, to] = [times[0], times.at(-1)];
  return from === undefined || to === undefined ? null : { from, to };
}

export interface Speed { median: number; slowest: number; samples: number }
/** Null when nothing finished yet. For simulated audits this is our drawing time, not Clothsy's. */
export function speed(audit: Audit): Speed | null {
  const times = audit.runs.filter(isDone).map((r) => r.state.latencyMs);
  return times.length ? { median: median(times), slowest: Math.max(...times), samples: times.length } : null;
}

export function verdictCounts(cells: readonly MatrixCell[]): Record<Verdict, number> & { waiting: number } {
  const counts = { safe: 0, warn: 0, check: 0, waiting: 0 };
  for (const c of cells) counts[c.final ?? "waiting"]++;
  return counts;
}

export interface FibCount { check: CheckId; changed: number; unchecked: number; ok: number }
/** How often each check passed, failed or could not be done, over the runs of one kind of garment. */
export function tally(audit: Audit, kind: "test-shirt" | "product"): FibCount[] {
  const rows = new Map<CheckId, FibCount>();
  for (const run of audit.runs.filter(isDone)) {
    if (run.garment.kind !== kind) continue;
    for (const f of run.state.reading.findings) {
      const row = rows.get(f.check) ?? { check: f.check, changed: 0, unchecked: 0, ok: 0 };
      row[f.outcome]++;
      rows.set(f.check, row);
    }
  }
  return [...rows.values()];
}

// ------------------------------------------------------------------ recheck
/**
 * "waiting" is a pair whose new try-on has not finished. "gone" is a pair this check never asked for.
 * "no-picture" is a pair where every try failed, before or now, so there is nothing to compare.
 */
export type Drift = "worse" | "better" | "same" | "new" | "waiting" | "gone" | "no-picture";
export interface CellDrift {
  key: string;
  productId: string;
  personId: string;
  before: Verdict | null;
  after: Verdict | null;
  drift: Drift;
  /** Checks whose outcome changed, newest finding included. */
  changes: { check: CheckId; before: Finding | null; after: Finding }[];
}

/** Pictures from a simulator, from storage and from a live engine are different evidence. Only like is compared with like. */
export const sameKind = (a: Pick<Audit, "mode">, b: Pick<Audit, "mode">): boolean => a.mode === b.mode;

const hasPicture = (c: MatrixCell): boolean => c.runs.some(isDone);

/** Compares our own verdicts, not the human ones: an override must not hide that the AI changed. Empty for checks of different kinds. */
export function compare(baseline: Audit, current: Audit): CellDrift[] {
  if (!sameKind(baseline, current)) return [];
  const old = new Map(matrix(baseline).map((c) => [c.key, c]));
  const now = matrix(current);
  const drifts = now.map((c): CellDrift => {
    const was = old.get(c.key);
    old.delete(c.key);
    const [before, after] = [was?.decision?.verdict ?? null, c.decision?.verdict ?? null];
    const drift: Drift =
      after === null ? "waiting"
      : !hasPicture(c) || (was && before !== null && !hasPicture(was)) ? "no-picture"
      : before === null ? "new"
      : before === after ? "same" : isWorse(after, before) ? "worse" : "better";
    const earlier = was ? (leadRun(baseline, was)?.state.reading.findings ?? []) : [];
    const changes = (leadRun(current, c)?.state.reading.findings ?? []).flatMap((f) => {
      const prev = earlier.find((e) => e.check === f.check) ?? null;
      return prev && prev.outcome !== f.outcome ? [{ check: f.check, before: prev, after: f }] : [];
    });
    return { key: c.key, productId: c.productId, personId: c.personId, before, after, drift, changes };
  });
  const gone = [...old.values()].map((c): CellDrift => ({ key: c.key, productId: c.productId, personId: c.personId, before: c.decision?.verdict ?? null, after: null, drift: "gone", changes: [] }));
  return [...drifts, ...gone];
}

// ------------------------------------------------------------------ export
/** One row per finding, and one row for each try that has no finding because it failed or is not finished. */
export function exportRows(audit: Audit, names: { product(id: string): string; person(id: string): string }): ExportRow[] {
  return matrix(audit).flatMap((c) =>
    c.runs.flatMap((run): ExportRow[] => {
      const about = {
        product: names.product(c.productId), person: names.person(c.personId), attempt: run.repeat,
        ourVerdict: c.decision?.verdict ?? null, finalVerdict: c.final, overrideNote: c.override?.note ?? "", mode: audit.mode,
      };
      if (!isDone(run)) {
        const failed = run.state.status === "failed";
        return [{
          ...about, status: failed ? "failed" : "waiting", check: null, outcome: null, severity: "", headline: run.state.status === "failed" ? run.state.failure.message : "Not finished yet.",
          measured: null, expected: null, unit: "", confidence: null, capturedAt: null, latencyMs: null,
        }];
      }
      const { reading, source, finishedAt, latencyMs } = run.state;
      // A reused or replayed picture keeps the time it was really made, so old evidence never looks new.
      const capturedAt = source.mode === "simulated" ? finishedAt : source.capturedAt;
      return reading.findings.map((f) => ({
        ...about, status: "done", check: f.check, outcome: f.outcome, severity: f.severity, headline: f.headline,
        measured: f.measured, expected: f.expected, unit: f.unit, confidence: f.confidence, capturedAt, latencyMs,
      }));
    }),
  );
}
