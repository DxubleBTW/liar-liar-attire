/**
 * Plays back try-ons we already paid for. It never talks to Clothsy and never spends a credit.
 */
import { z } from "zod";
import { ContentHashSchema, type ContentHash } from "@/core/domain";
import type { BlobStore, TryOnProgress, TryOnProvider, TryOnRequest } from "@/server/contracts";
import { failed, finished, type FailureText } from "./progress";
import { requestKey } from "./request-key";

export const ReplayEntrySchema = z.object({
  tryOnId: z.string().min(1),
  capturedAt: z.iso.datetime(),
  latencyMs: z.number().nonnegative(),
  image: ContentHashSchema,
});
export type ReplayEntry = z.infer<typeof ReplayEntrySchema>;

export interface ReplayProviderOptions {
  blobs: BlobStore;
  find: (key: ContentHash) => Promise<ReplayEntry | null>;
}

const NO_RESULT: FailureText = { kind: "not-configured", message: "We have no saved result for this pair.", retryable: false };

export function createReplayProvider(options: ReplayProviderOptions): TryOnProvider {
  async function start(request: TryOnRequest): Promise<TryOnProgress> {
    const found = await options.find(requestKey(request));
    // find() may read a file, so the entry is checked before we trust it.
    const entry = ReplayEntrySchema.safeParse(found);
    if (!entry.success) return failed(NO_RESULT, false);
    const blob = await options.blobs.get(entry.data.image);
    if (!blob) return failed(NO_RESULT, false);
    const { tryOnId, capturedAt, latencyMs } = entry.data;
    return finished({ status: "success", bytes: blob.bytes, mime: blob.mime, source: { mode: "replay", tryOnId, capturedAt }, latencyMs });
  }

  return {
    mode: "replay",
    start,
    // start() always finishes at once, so there is never a ticket to check.
    check: async () => failed(NO_RESULT, false),
  };
}
