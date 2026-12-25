/**
 * The one definition of everything an audit stores or shows.
 * Types are inferred from the schemas so saved files, API replies and UI cannot drift apart.
 */
import { z } from "zod";

// ---------------------------------------------------------------- geometry
export const PointSchema = z.object({ x: z.number(), y: z.number() });
export type Point = z.infer<typeof PointSchema>;

/** Four corners in image pixels: top-left, top-right, bottom-right, bottom-left. */
export const QuadSchema = z.tuple([PointSchema, PointSchema, PointSchema, PointSchema]);
export type Quad = z.infer<typeof QuadSchema>;

// ---------------------------------------------------------------- findings
/** What we can say about one printed mark. These four "not fine" states are never merged. */
export const MARK_STATES = ["present", "moved", "changed", "missing", "hidden", "unreadable"] as const;
export const MarkStateSchema = z.enum(MARK_STATES);
export type MarkState = z.infer<typeof MarkStateSchema>;

export const MarkReadingSchema = z.object({
  /** Mark id from the design, such as "R3C2". */
  id: z.string(),
  /** The number printed on the shirt. */
  number: z.number().int(),
  state: MarkStateSchema,
  /** Where the mark is, or where it should have been. Null when we cannot place it. */
  quad: QuadSchema.nullable(),
  /** Color distance from the printed color after correcting for light. Null when unread. */
  colorError: z.number().nullable(),
  note: z.string(),
});
export type MarkReading = z.infer<typeof MarkReadingSchema>;

export const SHIRT_CHECKS = ["marks", "order", "hem", "width", "print", "color", "numbers", "place"] as const;
export const PRODUCT_CHECKS = ["place", "color", "length", "silhouette", "print", "logo", "outfit"] as const;
export const CheckIdSchema = z.enum([...SHIRT_CHECKS, "length", "silhouette", "logo", "outfit"]);
export type CheckId = z.infer<typeof CheckIdSchema>;

/** "unchecked" means the evidence was too weak. It is never treated as a pass. */
export const OutcomeSchema = z.enum(["ok", "changed", "unchecked"]);
export type Outcome = z.infer<typeof OutcomeSchema>;

export const FindingSchema = z.object({
  check: CheckIdSchema,
  outcome: OutcomeSchema,
  /** How far past tolerance. "none" unless the outcome is "changed". */
  severity: z.enum(["none", "minor", "major"]),
  /** One plain sentence a shop worker can act on. */
  headline: z.string(),
  /** Why we believe it, or why we could not check. */
  because: z.string(),
  measured: z.number().nullable(),
  expected: z.number().nullable(),
  tolerance: z.number().nullable(),
  unit: z.enum(["percent", "marks", "delta-e", "ratio", "rows"]),
  /** 0 to 1. How sure we are of this outcome. */
  confidence: z.number().min(0).max(1),
  marks: z.array(z.string()),
  regions: z.array(QuadSchema),
});
export type Finding = z.infer<typeof FindingSchema>;

export const ReadingSchema = z.object({
  kind: z.enum(["test-shirt", "control", "product"]),
  thresholdsVersion: z.string(),
  imageWidth: z.number().int().positive(),
  imageHeight: z.number().int().positive(),
  findings: z.array(FindingSchema),
  marks: z.array(MarkReadingSchema),
  /** Milliseconds our own measurement took. Not Clothsy's time. */
  measuredInMs: z.number().nonnegative(),
});
export type Reading = z.infer<typeof ReadingSchema>;

// ---------------------------------------------------------------- verdicts
export const VERDICTS = ["safe", "warn", "check"] as const;
export const VerdictSchema = z.enum(VERDICTS);
export type Verdict = z.infer<typeof VerdictSchema>;

export const VERDICT_LABEL: Record<Verdict, string> = {
  safe: "Safe to show",
  warn: "Show with a warning",
  check: "Check by hand",
};

export const DecisionSchema = z.object({
  verdict: VerdictSchema,
  reason: z.string(),
  nextStep: z.string(),
  /** Caption the gate shows beside the preview. Null when the preview is safe or held back. */
  shopperCaption: z.string().nullable(),
});
export type Decision = z.infer<typeof DecisionSchema>;

export const OverrideSchema = z.object({
  verdict: VerdictSchema,
  note: z.string().trim().min(3).max(500),
  at: z.iso.datetime(),
});
export type Override = z.infer<typeof OverrideSchema>;

// ---------------------------------------------------------------- try-on runs
export const MODES = ["simulated", "replay", "live"] as const;
export const ModeSchema = z.enum(MODES);
export type Mode = z.infer<typeof ModeSchema>;

export const SourceSchema = z.discriminatedUnion("mode", [
  z.object({ mode: z.literal("simulated"), simulatorVersion: z.string(), seed: z.number().int() }),
  z.object({ mode: z.literal("replay"), tryOnId: z.string(), capturedAt: z.iso.datetime() }),
  z.object({ mode: z.literal("live"), tryOnId: z.string(), capturedAt: z.iso.datetime() }),
]);
export type Source = z.infer<typeof SourceSchema>;

/** Every way a try-on can fail, in our words. Clothsy's codes map onto these. */
export const FAILURE_KINDS = [
  "timeout",
  "photo-refused",
  "garment-refused",
  "rate-limited",
  "no-credits",
  "budget-blocked",
  "bad-image",
  "expired-result",
  "not-configured",
  "service-down",
  "failed",
] as const;
export const FailureSchema = z.object({
  kind: z.enum(FAILURE_KINDS),
  /** Safe to show on screen. Never holds a key, URL or stack trace. */
  message: z.string(),
  retryable: z.boolean(),
  creditSpent: z.boolean(),
});
export type Failure = z.infer<typeof FailureSchema>;

/** SHA-256 of the exact bytes. The original file is stored under this name, unchanged. */
export const ContentHashSchema = z.string().regex(/^[a-f0-9]{64}$/);
export type ContentHash = z.infer<typeof ContentHashSchema>;

export const GarmentRefSchema = z.object({
  kind: z.enum(["test-shirt", "control", "product"]),
  id: z.string(),
});
export type GarmentRef = z.infer<typeof GarmentRefSchema>;

export const RunStateSchema = z.discriminatedUnion("status", [
  z.object({ status: z.literal("queued") }),
  z.object({ status: z.literal("running"), startedAt: z.iso.datetime(), ticket: z.string() }),
  z.object({
    status: z.literal("done"),
    startedAt: z.iso.datetime(),
    finishedAt: z.iso.datetime(),
    /** Time from request to finished image. For simulated runs this is our simulator's time. */
    latencyMs: z.number().nonnegative(),
    image: ContentHashSchema,
    source: SourceSchema,
    reading: ReadingSchema,
  }),
  z.object({ status: z.literal("failed"), finishedAt: z.iso.datetime(), failure: FailureSchema }),
]);
export type RunState = z.infer<typeof RunStateSchema>;

export const RunSchema = z.object({
  id: z.string(),
  personId: z.string(),
  garment: GarmentRefSchema,
  /** 1 for the first try, 2 for the first repeat, and so on. */
  repeat: z.number().int().min(1),
  state: RunStateSchema,
});
export type Run = z.infer<typeof RunSchema>;
export type DoneRun = Run & { state: Extract<RunState, { status: "done" }> };

// ---------------------------------------------------------------- audits
export const AuditSchema = z.object({
  schema: z.literal(1),
  id: z.string().regex(/^[a-z0-9-]{3,64}$/),
  name: z.string().min(1).max(120),
  createdAt: z.iso.datetime(),
  mode: ModeSchema,
  /** Which made-up engine a simulated audit used. Absent on real ones. */
  scenario: z.enum(["first", "update"]).optional(),
  /** Test-shirt design id, with version and seed, so the audit can be repeated exactly. */
  shirt: z.object({ id: z.string(), version: z.enum(["1", "2"]), seed: z.number().int() }),
  thresholdsVersion: z.string(),
  productIds: z.array(z.string()).max(24),
  personIds: z.array(z.string()).min(1).max(12),
  runs: z.array(RunSchema),
  /** Human decisions, keyed by cellKey(productId, personId). They always win over ours. */
  overrides: z.record(z.string(), OverrideSchema),
  /** The earlier audit this one is compared with, if any. */
  baselineId: z.string().nullable(),
}).refine(
  // Every label on screen comes from the audit's mode, so its pictures must have come from there.
  (audit) => audit.runs.every((run) => run.state.status !== "done" || run.state.source.mode === audit.mode),
  { message: "Every finished try-on must come from the same kind of engine as its audit.", path: ["runs"] },
);
export type Audit = z.infer<typeof AuditSchema>;

export const cellKey = (productId: string, personId: string): string => `${productId}~${personId}`;

export const isDone = (run: Run): run is DoneRun => run.state.status === "done";
