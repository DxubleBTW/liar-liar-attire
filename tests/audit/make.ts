/** Builders for findings, readings, runs and audits. Every builder returns schema-valid data. */
import { createHash } from "node:crypto";
import {
  AuditSchema, PRODUCT_CHECKS, SHIRT_CHECKS,
  type Audit, type CheckId, type ContentHash, type Failure, type Finding, type GarmentRef, type Override, type Reading, type Run, type Verdict,
} from "@/core/domain";

export const T0 = "2026-12-24T14:00:00.000Z";
export const T1 = "2026-12-24T14:00:05.000Z";

export type ProductCheck = (typeof PRODUCT_CHECKS)[number];
export type ShirtCheck = (typeof SHIRT_CHECKS)[number];
/** One word per finding: "minor" and "major" are changed findings of that severity. */
export type State = "ok" | "minor" | "major" | "unchecked";

const UNIT: Record<string, Finding["unit"]> = { place: "percent", color: "delta-e", length: "percent", silhouette: "percent", print: "ratio", logo: "ratio", outfit: "percent" };

export function finding(check: CheckId, state: State, extra: Partial<Finding> = {}): Finding {
  const outcome = state === "minor" || state === "major" ? "changed" : state;
  const headline = { ok: `The ${check} is right.`, minor: `The ${check} changed a little.`, major: `The ${check} changed a lot.`, unchecked: `We could not check the ${check}.` }[state];
  return {
    check, outcome, severity: outcome === "changed" ? (state as "minor" | "major") : "none", headline, because: `Because of the ${check}.`,
    measured: null, expected: null, tolerance: null, unit: UNIT[check] ?? "marks", confidence: 0.8, marks: [], regions: [], ...extra,
  };
}

export function reading(findings: Finding[], kind: Reading["kind"] = "product"): Reading {
  return { kind, thresholdsVersion: "test", imageWidth: 768, imageHeight: 1152, findings, marks: [], measuredInMs: 1 };
}

/** A product reading. Checks not named are "ok"; pass `null` to leave a check out. */
export function product(states: Partial<Record<ProductCheck, State | null>> = {}): Reading {
  return reading(PRODUCT_CHECKS.flatMap((check) => {
    const state = states[check] === undefined ? "ok" : states[check];
    return state === null ? [] : [finding(check, state)];
  }));
}

/** A test-shirt reading. Checks not named are "ok"; pass `null` to leave a check out. */
export function shirt(states: Partial<Record<ShirtCheck, State | null>> = {}): Reading {
  return reading(SHIRT_CHECKS.flatMap((check) => {
    const state = states[check] === undefined ? "ok" : states[check];
    return state === null ? [] : [finding(check, state)];
  }), "test-shirt");
}

export const hashOf = (text: string): ContentHash => createHash("sha256").update(text).digest("hex");

export const PRODUCT = (id: string): GarmentRef => ({ kind: "product", id });
export const SHIRT: GarmentRef = { kind: "test-shirt", id: "blocks" };
export const CONTROL: GarmentRef = { kind: "control", id: "plain" };

interface RunOptions { repeat?: number }
const base = (personId: string, garment: GarmentRef, { repeat = 1 }: RunOptions) => ({ id: `${personId}-${garment.id}-${repeat}`, personId, garment, repeat });

export const queued = (personId: string, garment: GarmentRef, options: RunOptions = {}): Run => ({ ...base(personId, garment, options), state: { status: "queued" } });

export const running = (personId: string, garment: GarmentRef, options: RunOptions = {}): Run => ({ ...base(personId, garment, options), state: { status: "running", startedAt: T0, ticket: "ticket" } });

export function failed(personId: string, garment: GarmentRef, options: RunOptions & { failure?: Partial<Failure> } = {}): Run {
  const failure: Failure = { kind: "failed", message: "It broke.", retryable: false, creditSpent: false, ...options.failure };
  return { ...base(personId, garment, options), state: { status: "failed", finishedAt: T1, failure } };
}

export function done(personId: string, garment: GarmentRef, read: Reading, options: RunOptions & { latencyMs?: number; finishedAt?: string } = {}): Run {
  const b = base(personId, garment, options);
  return {
    ...b,
    state: {
      status: "done", startedAt: T0, finishedAt: options.finishedAt ?? T1, latencyMs: options.latencyMs ?? 1000, image: hashOf(b.id),
      source: { mode: "simulated", simulatorVersion: "1", seed: 1 }, reading: read,
    },
  };
}

export const override = (verdict: Verdict, note = "Looked at it myself."): Override => ({ verdict, note, at: T1 });

export function audit(parts: { productIds: string[]; personIds: string[]; runs: Run[]; overrides?: Record<string, Override>; id?: string }): Audit {
  return AuditSchema.parse({
    schema: 1, id: parts.id ?? "audit-test", name: "Test audit", createdAt: T0, mode: "simulated",
    shirt: { id: "blocks", version: "1", seed: 1 }, thresholdsVersion: "test",
    productIds: parts.productIds, personIds: parts.personIds, runs: parts.runs, overrides: parts.overrides ?? {}, baselineId: null,
  });
}
