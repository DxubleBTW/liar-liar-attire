/** Reads an audit: the product-by-person matrix, its speed, and what changed since the last one. Pure functions only. */
import { cellKey, isDone, type Audit, type CheckId, type Decision, type DoneRun, type Finding, type Override, type Reading, type Run, type Verdict } from "./domain";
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
  /** What counts: the human's call if there is one, otherwise ours. */
  final: Verdict | null;
}

export const readingsOf = (runs: readonly Run[]): Reading[] => runs.filter(isDone).map((r) => r.state.reading);

export function shirtRun(audit: Audit, personId: string): DoneRun | null {
  return audit.runs.filter(isDone).find((r) => r.personId === personId && r.garment.kind === "test-shirt") ?? null;
}

export function matrix(audit: Audit): MatrixCell[] {
  return audit.productIds.flatMap((productId) => audit.personIds.map((personId) => cell(audit, productId, personId)));
}

export function cell(audit: Audit, productId: string, personId: string): MatrixCell {
  const key = cellKey(productId, personId);
  const runs = audit.runs.filter((r) => r.garment.kind === "product" && r.garment.id === productId && r.personId === personId);
  const waiting = runs.length === 0 || runs.some((r) => r.state.status === "queued" || r.state.status === "running");
  const decision = waiting ? null : decide({ product: readingsOf(runs), shirt: shirtRun(audit, personId)?.state.reading ?? null, tries: runs.length });
  const override = audit.overrides[key] ?? null;
  return { key, productId, personId, runs, decision, override, final: override?.verdict ?? decision?.verdict ?? null };
}

export interface Progress { total: number; done: number; failed: number; waiting: number }
export function progress(audit: Audit): Progress {
  const done = audit.runs.filter((r) => r.state.status === "done").length;
  const failed = audit.runs.filter((r) => r.state.status === "failed").length;
  return { total: audit.runs.length, done, failed, waiting: audit.runs.length - done - failed };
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
export type Drift = "worse" | "better" | "same" | "new" | "gone";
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

/** Compares our own verdicts, not the human ones: an override must not hide that the AI changed. */
export function compare(baseline: Audit, current: Audit): CellDrift[] {
  const old = new Map(matrix(baseline).map((c) => [c.key, c]));
  const now = matrix(current);
  const drifts = now.map((c): CellDrift => {
    const was = old.get(c.key);
    old.delete(c.key);
    const [before, after] = [was?.decision?.verdict ?? null, c.decision?.verdict ?? null];
    const drift: Drift = before === null || after === null ? (before === after ? "same" : before === null ? "new" : "gone") : before === after ? "same" : isWorse(after, before) ? "worse" : "better";
    const earlier = was ? readingsOf(was.runs)[0]?.findings ?? [] : [];
    const changes = (readingsOf(c.runs)[0]?.findings ?? []).flatMap((f) => {
      const prev = earlier.find((e) => e.check === f.check) ?? null;
      return prev && prev.outcome !== f.outcome ? [{ check: f.check, before: prev, after: f }] : [];
    });
    return { key: c.key, productId: c.productId, personId: c.personId, before, after, drift, changes };
  });
  const gone = [...old.values()].map((c): CellDrift => ({ key: c.key, productId: c.productId, personId: c.personId, before: c.decision?.verdict ?? null, after: null, drift: "gone", changes: [] }));
  return [...drifts, ...gone];
}

// ------------------------------------------------------------------ export
export function exportRows(audit: Audit, names: { product(id: string): string; person(id: string): string }): ExportRow[] {
  return matrix(audit).flatMap((c) =>
    c.runs.filter(isDone).flatMap((run) =>
      run.state.reading.findings.map((f): ExportRow => ({
        product: names.product(c.productId),
        person: names.person(c.personId),
        ourVerdict: c.decision?.verdict ?? "check",
        finalVerdict: c.final ?? "check",
        overrideNote: c.override?.note ?? "",
        check: f.check,
        outcome: f.outcome,
        severity: f.severity,
        headline: f.headline,
        measured: f.measured,
        expected: f.expected,
        unit: f.unit,
        confidence: f.confidence,
        mode: run.state.source.mode,
        capturedAt: run.state.finishedAt,
        latencyMs: run.state.latencyMs,
      })),
    ),
  );
}
