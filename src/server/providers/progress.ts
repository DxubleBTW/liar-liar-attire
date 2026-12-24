import type { Failure } from "@/core/domain";
import type { TryOnOutcome, TryOnProgress } from "@/server/contracts";

/** What went wrong, before we know whether a credit was used. */
export type FailureText = Omit<Failure, "creditSpent">;

export const pending = (ticket: string): TryOnProgress => ({ status: "pending", ticket });

export const finished = (outcome: TryOnOutcome): TryOnProgress => ({ status: "finished", outcome });

export const failed = (text: FailureText, creditSpent: boolean): TryOnProgress =>
  finished({ status: "failed", failure: { ...text, creditSpent } });
