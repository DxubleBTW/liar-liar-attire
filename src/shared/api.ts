/**
 * The contract between the pages and the server. Both sides import these schemas, so neither can drift.
 * Every error reply is an ApiError with a message that is safe to show as it is.
 */
import { z } from "zod";
import { AuditSchema, FailureSchema, ModeSchema, ReadingSchema, SourceSchema, VerdictSchema } from "@/core/domain";

export const ApiErrorSchema = z.object({
  error: z.object({
    code: z.enum(["bad-request", "not-found", "too-many-requests", "too-large", "bad-image", "consent-needed", "live-off", "wrong-code", "conflict", "read-only", "server"]),
    message: z.string(),
    /** Seconds to wait, on too-many-requests only. */
    retryAfter: z.number().int().positive().optional(),
  }),
});
export type ApiError = z.infer<typeof ApiErrorSchema>;

// ------------------------------------------------------------------ audits
const auditFields = {
  name: z.string().trim().min(1).max(120),
  productIds: z.array(z.string()).min(1).max(6),
  personIds: z.array(z.string()).min(1).max(5),
  repeats: z.number().int().min(1).max(3).default(1),
  baselineId: z.string().regex(/^[a-z0-9-]{3,64}$/).nullable().default(null),
};

/** A live check started in the browser with the judge code. Every other live check belongs to the command line. */
export const isJudgeCheck = (id: string): boolean => id.startsWith("judge-");

export const NewAuditSchema = z.discriminatedUnion("mode", [
  z.strictObject({ ...auditFields, mode: z.literal("simulated"), scenario: z.enum(["first", "update"]), control: z.boolean().default(true) }),
  // Saved results hold no plain white shirt, so control defaults to false here and the route refuses true.
  z.strictObject({ ...auditFields, mode: z.literal("replay"), control: z.boolean().default(false) }),
  // Real try-ons, for a judge with the code. Kept small, because each picture costs a credit.
  z.strictObject({ mode: z.literal("live"), code: z.string().max(100), name: auditFields.name, productIds: z.array(z.string()).min(1).max(2), personIds: z.array(z.string()).length(1) }),
]);
export type NewAuditInput = z.input<typeof NewAuditSchema>;

/** POST /api/audits, GET /api/audits/:id, POST /api/audits/:id/advance, PUT and DELETE /api/audits/:id/overrides/:key */
export const AuditReplySchema = z.object({ audit: AuditSchema });
export type AuditReply = z.infer<typeof AuditReplySchema>;

export const OverrideInputSchema = z.strictObject({ verdict: VerdictSchema, note: z.string().trim().min(3).max(500) });
export type OverrideInput = z.infer<typeof OverrideInputSchema>;

// ------------------------------------------------------------------ the gate
/** GET /api/gate?audit=ID&product=ID&person=ID. What a shop page asks before it shows a try-on. */
export const GateReplySchema = z.object({
  /** preview: show the try-on. caption: show it with the caption. photo: show the normal product photo instead. */
  show: z.enum(["preview", "caption", "photo"]),
  image: z.string().nullable(),
  caption: z.string().nullable(),
  /** Always shown with the try-on: "AI-generated try-on", or "Simulated try-on" for pretend engines. */
  label: z.string(),
  mode: ModeSchema.nullable(),
  /** For the shop's own logs. Shoppers never see it. */
  reason: z.string(),
  decidedBy: z.enum(["checker", "person", "nobody"]),
});
export type GateReply = z.infer<typeof GateReplySchema>;

// ------------------------------------------------------------------ one live try-on
/** GET /api/live. Says whether a live try-on can start right now, and why not. Never says anything about the key. */
export const LiveStatusSchema = z.object({ available: z.boolean(), reason: z.string(), leftToday: z.number().int().nonnegative() });
export type LiveStatus = z.infer<typeof LiveStatusSchema>;

/** POST /api/live (multipart: photo, productId, adult="yes", consent="yes"), GET and DELETE /api/live/:id */
export const LiveTrySchema = z.object({
  id: z.string().regex(/^try-[a-f0-9]{24}$/),
  productId: z.string(),
  createdAt: z.iso.datetime(),
  /** The photo and the result are deleted at this time, or earlier on request. */
  deleteAfter: z.iso.datetime(),
  state: z.discriminatedUnion("status", [
    z.object({ status: z.literal("running") }),
    z.object({ status: z.literal("failed"), failure: FailureSchema }),
    z.object({ status: z.literal("done"), image: z.string(), source: SourceSchema, latencyMs: z.number(), reading: ReadingSchema }),
  ]),
});
export type LiveTry = z.infer<typeof LiveTrySchema>;
