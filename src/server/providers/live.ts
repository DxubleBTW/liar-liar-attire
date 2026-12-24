/**
 * Paid try-ons through the official clothsy-ai SDK. Every create holds a ledger reservation first,
 * and start() and check() are short steps, so a page can drive a long try-on without holding a request open.
 */
import { Clothsy, type TryOn } from "clothsy-ai";
import { ImageProblem, inspectResult } from "@/server/images/prepare";
import { FetchProblem, fetchImage } from "@/server/net/safe-fetch";
import {
  idempotencyKey,
  type BlobStore,
  type CreditLedger,
  type LedgerEntry,
  type TryOnProgress,
  type TryOnProvider,
  type TryOnRequest,
} from "@/server/contracts";
import { FAILURES, failureFor, surelyNotStarted } from "./live-failures";
import { failed, finished, pending, waiting, type FailureText } from "./progress";
import { requestKey } from "./request-key";

/** A try-on still pending this long after it started is reported as a temporary timeout; its ticket stays good. */
export const PENDING_LIMIT_MS = 5 * 60_000;
const EXPIRED_STATUSES: readonly number[] = [403, 404, 410];

/** An SDK retry can mask a paid, lost reply with a later refusal. Only the ledger may retry. */
export const createClothsyClient = (apiKey: string): Clothsy => new Clothsy({ apiKey, maxRetries: 0 });

export interface LiveProviderOptions {
  client: Clothsy;
  ledger: CreditLedger;
  blobs: BlobStore;
  /** Exact host names result images may be downloaded from. */
  resultHosts: readonly string[];
  now?: () => Date;
  fetchResult?: typeof fetchImage;
}

type Step = Promise<TryOnProgress>;

/** Joins callers onto one running step per id, so two identical calls make one set of requests. */
function joinRunning(running: Map<string, Step>, id: string, work: () => Step): Step {
  const found = running.get(id);
  if (found) return found;
  const step = work().finally(() => running.delete(id));
  running.set(id, step);
  return step;
}

/**
 * When this attempt was sent. Entries from before sentAt existed fall back to their own times. A retry keeps
 * the first attempt's createdAt, so from attempt 2 on that is updatedAt, the time of attachTryOn.
 */
function attemptStart(entry: LedgerEntry, fallback: number): number {
  const at = Date.parse(entry.sentAt ?? (entry.attempt === 1 ? entry.createdAt : entry.updatedAt));
  return Number.isFinite(at) ? at : fallback;
}

function downloadFailure(error: unknown): FailureText {
  if (!(error instanceof FetchProblem)) return FAILURES.unknown;
  const status = error.status ?? 0;
  if (error.code === "http-status" && EXPIRED_STATUSES.includes(status)) return FAILURES.expiredResult;
  if (error.code === "network" || error.code === "timeout" || status >= 500) return FAILURES.serviceDown;
  return FAILURES.unsafeResult;
}

export function createLiveProvider(options: LiveProviderOptions): TryOnProvider {
  const { client, ledger, blobs } = options;
  const now = options.now ?? (() => new Date());
  const fetchResult = options.fetchResult ?? fetchImage;
  const starts = new Map<string, Step>();
  const checks = new Map<string, Step>();
  /** When a poll first saw success, so a retried download does not stretch the latency. */
  const firstSeen = new Map<string, Date>();

  async function fromSaved(entry: LedgerEntry, result: NonNullable<LedgerEntry["result"]>): Step {
    const blob = await blobs.get(result.image);
    if (!blob || entry.tryOnId === null) return failed(FAILURES.lostResult, true);
    const source = { mode: "live", tryOnId: entry.tryOnId, capturedAt: result.capturedAt } as const;
    return finished({ status: "success", bytes: blob.bytes, mime: blob.mime, source, latencyMs: result.latencyMs });
  }

  /**
   * After a failed upload or a refused create on a fresh attempt. The refund applies only if no other
   * worker attached a try-on to this attempt meanwhile; if one did, this call carries on with that try-on.
   */
  async function refundOrContinue(entry: LedgerEntry, error: unknown): Step {
    const refund = await ledger.refund(entry.key, { attempt: entry.attempt, tryOnId: null });
    if (refund.status === "refunded") return failed(failureFor(error), false);
    const current = refund.entry;
    if (current.result) return fromSaved(current, current.result);
    if (current.tryOnId !== null) return pending(current.tryOnId);
    // Another worker holds the reservation and has no try-on yet. A later start will find it.
    return failed(failureFor(error), true);
  }

  async function send(request: TryOnRequest, entry: LedgerEntry, fresh: boolean): Step {
    const sentAt = now().toISOString();
    let personImageId: string;
    let garmentImageId: string;
    try {
      personImageId = (await client.images.upload(request.person.bytes, { contentType: request.person.mime })).id;
      garmentImageId = (await client.images.upload(request.garmentImage.bytes, { contentType: request.garmentImage.mime })).id;
    } catch (error) {
      // No create has gone out from this call for a fresh attempt. An existing entry may already hold
      // a create that was cut off, so it keeps its reservation.
      return fresh ? refundOrContinue(entry, error) : failed(failureFor(error), true);
    }
    let created: { id: string };
    try {
      created = await client.tryons.create({
        person: { imageId: personImageId },
        garment: { imageId: garmentImageId },
        title: request.title,
        consent: true,
        idempotencyKey: idempotencyKey(entry.key, entry.attempt),
      });
    } catch (error) {
      if (fresh && client.maxRetries === 0 && surelyNotStarted(error)) return refundOrContinue(entry, error);
      // It may have started and been charged. The next start sends the same Idempotency-Key, so
      // Clothsy returns that try-on instead of making a second one.
      return failed(failureFor(error), true);
    }
    const current = await ledger.attachTryOn(entry.key, { attempt: entry.attempt, tryOnId: created.id, sentAt });
    if (current.result) return fromSaved(current, current.result);
    // The entry only differs when it moved on to a later attempt while this answer was on its way.
    return current.tryOnId === null ? failed(FAILURES.unknown, true) : pending(current.tryOnId);
  }

  async function begin(request: TryOnRequest): Step {
    const reservation = await ledger.reserve(requestKey(request), request.purpose);
    if (reservation.status === "blocked") return failed(FAILURES.budgetBlocked, false);
    const { entry } = reservation;
    if (reservation.status === "existing") {
      if (entry.result) return fromSaved(entry, entry.result);
      if (entry.tryOnId !== null) return pending(entry.tryOnId);
    }
    return send(request, entry, reservation.status === "fresh");
  }

  async function collect(entry: LedgerEntry, tryOnId: string, url: string): Step {
    const seenAt = firstSeen.get(tryOnId) ?? now();
    firstSeen.set(tryOnId, seenAt);
    // Counted from the start of this attempt to the poll that first saw success, so it includes our polling gap.
    const latencyMs = Math.max(0, seenAt.getTime() - attemptStart(entry, seenAt.getTime()));
    let bytes: Uint8Array;
    try {
      bytes = await fetchResult(url, { allowHosts: options.resultHosts });
    } catch (error) {
      const text = downloadFailure(error);
      // A dropped connection or a busy server is temporary: the picture is paid for and kept for 24 hours.
      return text.retryable ? waiting(text, tryOnId) : failed(text, true);
    }
    let mime: "image/jpeg" | "image/png";
    try {
      ({ mime } = await inspectResult(bytes));
    } catch (error) {
      // Clothsy charged for a success, so the reservation stays and nothing is refunded.
      if (error instanceof ImageProblem) return failed(FAILURES.badResult, true);
      throw error;
    }
    const image = await blobs.put(bytes, mime);
    const capturedAt = seenAt.toISOString();
    await ledger.settle(entry.key, { image, mime, capturedAt, latencyMs });
    firstSeen.delete(tryOnId);
    return finished({ status: "success", bytes, mime, source: { mode: "live", tryOnId, capturedAt }, latencyMs });
  }

  async function poll(ticket: string): Step {
    const entry = await ledger.findByTryOn(ticket);
    // Only try-ons we paid for through the ledger are ever polled.
    if (!entry) return failed(FAILURES.unknownTryOn, false);
    if (entry.result) return fromSaved(entry, entry.result);
    // Deleted on purpose. Downloading it again would bring back a picture someone asked us to delete.
    if (entry.state === "discarded") return failed(FAILURES.deletedResult, true);
    let tryOn: TryOn;
    try {
      tryOn = await client.tryons.retrieve(ticket);
    } catch (error) {
      const text = failureFor(error);
      if (entry.state === "refunded") return failed(text, false);
      return text.retryable ? waiting(text, ticket) : failed(text, true);
    }
    if (tryOn.status === "pending") {
      const age = now().getTime() - attemptStart(entry, now().getTime());
      // The reservation and the ticket stay, so a later check can still collect the result without paying again.
      return age > PENDING_LIMIT_MS ? waiting(FAILURES.timeout, ticket) : pending(ticket);
    }
    // Clothsy reports a failed try-on with HTTP 200, and refunds it. Only this try-on's attempt is
    // refunded; if the entry has moved on, the refund is a no-op and this ticket still failed for free.
    if (tryOn.status === "failed") {
      await ledger.refund(entry.key, { attempt: entry.attempt, tryOnId: ticket });
      return failed(FAILURES.tryOnFailed, false);
    }
    if (tryOn.resultUrl === null) return failed(FAILURES.unknown, true);
    return collect(entry, ticket, tryOn.resultUrl);
  }

  return {
    mode: "live",
    start: (request) => joinRunning(starts, requestKey(request), () => begin(request)),
    check: (ticket) => joinRunning(checks, ticket, () => poll(ticket)),
  };
}
