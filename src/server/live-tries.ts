/**
 * One live try-on for a shopper: their photo, one paid try-on of one product, and one reading of the result.
 * The photo and the result are private. Each is listed under private-blobs/<hash> before its bytes are stored,
 * so /api/images can refuse them. Live requests sweep expired tries and shoppers can delete theirs sooner.
 */
import { randomBytes } from "node:crypto";
import { z } from "zod";
import { ContentHashSchema, FailureSchema, ReadingSchema, SourceSchema, type ContentHash, type Failure, type GarmentRef } from "@/core/domain";
import type { LiveStatus, LiveTry } from "@/shared/api";
import type { BlobStore, CreditLedger, TryOnProgress, TryOnProvider } from "./contracts";
import { garmentInput, titleOf } from "./garments";
import { logError } from "./http";
import type { PreparedUpload } from "./images/prepare";
import { measure } from "./measure";
import { sha256Hex, type Store } from "./store/memory-store";

export const LIVE_TTL_MS = 24 * 3_600_000;
const RETRY_WINDOW_MS = 30 * 60_000;
const SWEEP_INTERVAL_MS = 60_000;
const TRIES = "live-tries";
const PRIVATE = "private-blobs";

const StoredStateSchema = z.discriminatedUnion("status", [
  z.object({ status: z.literal("running"), ticket: z.string().min(1).nullable() }),
  z.object({ status: z.literal("failed"), failure: FailureSchema }),
  z.object({ status: z.literal("done"), image: ContentHashSchema, source: SourceSchema, latencyMs: z.number().nonnegative(), reading: ReadingSchema }),
]);
type StoredState = z.infer<typeof StoredStateSchema>;

const StoredTrySchema = z.object({
  id: z.string().regex(/^try-[a-f0-9]{24}$/),
  productId: z.string(),
  createdAt: z.iso.datetime(),
  deleteAfter: z.iso.datetime(),
  photo: ContentHashSchema,
  state: StoredStateSchema,
  deleting: z.literal(true).exactOptional(),
});
type StoredTry = z.infer<typeof StoredTrySchema>;

const OwnersSchema = z.object({ owners: z.array(z.string()) });

export const isTryId = (id: string): boolean => /^try-[a-f0-9]{24}$/.test(id);

/**
 * Blobs that must never be served publicly. The marker stays even when no try uses the hash any more, so bytes
 * that come back later under the same hash are still private.
 */
export interface PrivateBlobs {
  /** For the live provider, which stores results itself. Marks the hash private before the bytes are stored. */
  readonly blobs: BlobStore;
  hold(owner: string, bytes: Uint8Array, mime: "image/jpeg" | "image/png"): Promise<ContentHash>;
  /** Drops one try's hold on a shopper's photo. The bytes are deleted once no try holds them. */
  release(owner: string, hash: ContentHash): Promise<void>;
  /** The same for a paid result, which the credit ledger may also point to. See createPrivateBlobs. */
  releaseResult(owner: string, hash: ContentHash): Promise<void>;
  isPrivate(hash: ContentHash): Promise<boolean>;
}

/**
 * A shopper's result is also the ledger's saved result for its request, which the next identical request would
 * reuse. The privacy promise wins: once no live try holds the result, its bytes are deleted even though the ledger
 * points at them. So the ledger never points at a missing picture, its entries for that picture are first marked
 * discarded (still paid, picture gone on purpose), and a later identical request buys a new attempt with a new
 * Idempotency-Key instead of failing as "lost". Pictures only audits point to are not private and never pass here.
 */
export function createPrivateBlobs(store: Store, ledger: Pick<CreditLedger, "discard">): PrivateBlobs {
  const owners = (value: unknown): string[] => (value === null ? [] : OwnersSchema.parse(value).owners);
  // Every change to one hash runs inside records.update(), so a hold and a release of the same hash never interleave.
  const mark = (hash: ContentHash, edit: (current: string[]) => Promise<string[]>): Promise<{ owners: string[] }> =>
    store.records.update(PRIVATE, hash, async (value) => ({ owners: await edit(owners(value)) }));
  const put = async (owner: string | null, bytes: Uint8Array, mime: "image/jpeg" | "image/png"): Promise<ContentHash> => {
    const hash = sha256Hex(bytes);
    // Readers do not take the update lock. Commit the permanent marker before exposing any bytes.
    await store.records.update(PRIVATE, hash, (value) => ({ owners: owners(value) }));
    await mark(hash, async (current) => {
      await store.blobs.put(bytes, mime);
      return owner === null || current.includes(owner) ? current : [...current, owner];
    });
    return hash;
  };
  const drop = async (owner: string, hash: ContentHash, beforeDelete: () => Promise<unknown>): Promise<void> => {
    await mark(hash, async (current) => {
      const left = current.filter((o) => o !== owner);
      if (left.length === 0) {
        // The bytes go even when the ledger cannot be updated; the error is passed on so the delete is tried again.
        try {
          await beforeDelete();
        } finally {
          await store.blobs.delete(hash);
        }
      }
      return left;
    });
  };
  return {
    blobs: { put: (bytes, mime) => put(null, bytes, mime), get: (hash) => store.blobs.get(hash), delete: (hash) => store.blobs.delete(hash) },
    hold: (owner, bytes, mime) => put(owner, bytes, mime),
    release: (owner, hash) => drop(owner, hash, async () => undefined),
    releaseResult: (owner, hash) => drop(owner, hash, () => ledger.discard(hash)),
    isPrivate: async (hash) => (await store.records.read(PRIVATE, hash)) !== null,
  };
}

export interface LiveTries {
  /** False when live try-ons are off here. Nothing below can then pay for anything. */
  readonly available: boolean;
  status(leftToday: number): LiveStatus;
  start(productId: string, photo: PreparedUpload): Promise<LiveTry>;
  /** Checks a running try once. Null when it does not exist or has expired, in which case it is deleted. */
  get(id: string): Promise<LiveTry | null>;
  image(id: string): Promise<{ bytes: Uint8Array; mime: "image/jpeg" | "image/png" } | null>;
  remove(id: string): Promise<void>;
  /** Checks for expired tries at most once a minute. Direct reads always enforce expiry. */
  sweep(): Promise<void>;
  isPrivate(hash: ContentHash): Promise<boolean>;
}

class TryGone extends Error {
  override name = "TryGone";
}

const unreadable: Failure = { kind: "bad-image", message: "The finished picture could not be checked, so it is not shown.", retryable: false, creditSpent: true };

export function createLiveTries(options: { store: Store; provider: TryOnProvider | null; privateBlobs: PrivateBlobs; now: () => Date }): LiveTries {
  const { store, provider, privateBlobs, now } = options;
  let nextSweep = 0;
  const garmentOf = (productId: string): GarmentRef => ({ kind: "product", id: productId });

  const load = async (id: string): Promise<StoredTry | null> => {
    const raw = await store.records.read(TRIES, id);
    return raw === null ? null : StoredTrySchema.parse(raw);
  };
  const expired = (record: StoredTry): boolean => now().getTime() >= Date.parse(record.deleteAfter);

  const setState = (id: string, state: StoredState): Promise<StoredTry> =>
    store.records.update(TRIES, id, (current) => {
      if (current === null) throw new TryGone();
      const record = StoredTrySchema.parse(current);
      if (record.deleting) throw new TryGone();
      // An older poll might arrive after a second one finished.
      return record.state.status === "running" ? { ...record, state: StoredStateSchema.parse(state) } : record;
    });

  async function remove(id: string): Promise<void> {
    // Freeze the list of holds before releasing either of them. A sweep can resume a failed delete.
    let record: StoredTry;
    try {
      record = await store.records.update(TRIES, id, (current): StoredTry => {
        if (current === null) throw new TryGone();
        return { ...StoredTrySchema.parse(current), deleting: true };
      });
    } catch (error) {
      if (error instanceof TryGone) return;
      throw error;
    }
    await privateBlobs.release(id, record.photo);
    if (record.state.status === "done") await privateBlobs.releaseResult(id, record.state.image);
    await store.records.delete(TRIES, id);
  }

  async function finish(record: StoredTry, progress: TryOnProgress): Promise<StoredTry> {
    if (progress.status === "pending") return setState(record.id, { status: "running", ticket: progress.ticket });
    const { outcome } = progress;
    if (outcome.status === "failed") {
      const { ticket, failure } = outcome;
      if (ticket && failure.retryable && now().getTime() - Date.parse(record.createdAt) < RETRY_WINDOW_MS) {
        return setState(record.id, { status: "running", ticket });
      }
      return setState(record.id, { status: "failed", failure });
    }
    const image = await privateBlobs.hold(record.id, outcome.bytes, outcome.mime);
    let state: StoredState;
    try {
      const photo = await store.blobs.get(record.photo);
      if (!photo) throw new TryGone();
      const reading = await measure(garmentOf(record.productId), outcome.bytes, photo.bytes, null);
      state = { status: "done", image, source: outcome.source, latencyMs: outcome.latencyMs, reading };
    } catch (error) {
      logError("live-measure", error);
      state = { status: "failed", failure: unreadable };
    }
    let saved: StoredTry | undefined;
    try {
      saved = await setState(record.id, state);
      return saved;
    } finally {
      // A deleted try or a competing terminal response cannot keep an unreferenced result.
      if (saved?.state.status !== "done" || saved.state.image !== image) await privateBlobs.releaseResult(record.id, image);
    }
  }

  const reply = (record: StoredTry): LiveTry => ({
    id: record.id,
    productId: record.productId,
    createdAt: record.createdAt,
    deleteAfter: record.deleteAfter,
    state:
      record.state.status === "running"
        ? { status: "running" }
        : record.state.status === "failed"
          ? { status: "failed", failure: record.state.failure }
          : { status: "done", image: `/api/live/${record.id}/image`, source: record.state.source, latencyMs: record.state.latencyMs, reading: record.state.reading },
  });

  /** Reads a try that may still be shown. An expired or half-deleted one is gone for the reader, even if the disk is busy. */
  async function fresh(id: string): Promise<StoredTry | null> {
    const record = await load(id);
    if (!record) return null;
    if (!record.deleting && !expired(record)) return record;
    try {
      await remove(id);
    } catch (error) {
      // The next sweep tries again.
      logError("live-delete", error);
    }
    return null;
  }

  return {
    available: provider !== null,
    status: (leftToday) =>
      provider === null
        ? { available: false, reason: "Live try-ons are turned off here.", leftToday: 0 }
        : leftToday > 0
          ? { available: true, reason: "Live try-ons are on.", leftToday }
          : { available: false, reason: "Today's live try-ons are used up. Please come back tomorrow.", leftToday: 0 },

    async start(productId, photo) {
      if (!provider) throw new Error("Live try-ons are off.");
      const at = now();
      const id = `try-${randomBytes(12).toString("hex")}`;
      await privateBlobs.hold(id, photo.bytes, photo.mime);
      const record: StoredTry = {
        id, productId, createdAt: at.toISOString(), deleteAfter: new Date(at.getTime() + LIVE_TTL_MS).toISOString(), photo: photo.hash,
        state: { status: "running", ticket: null },
      };
      try {
        await store.records.write(TRIES, id, record);
        const garment = garmentOf(productId);
        const progress = await provider.start({
          personId: id, garment, repeat: 1, person: { bytes: photo.bytes, mime: photo.mime, hash: photo.hash },
          garmentImage: await garmentInput(garment), title: titleOf(garment), purpose: "reserve",
        });
        return reply(await finish(record, progress));
      } catch (error) {
        // A try that could not start keeps nothing of the shopper's.
        await privateBlobs.release(id, photo.hash);
        await store.records.delete(TRIES, id);
        throw error;
      }
    },

    async get(id) {
      const record = await fresh(id);
      if (!record) return null;
      if (record.state.status !== "running" || record.state.ticket === null || !provider) return reply(record);
      try {
        return reply(await finish(record, await provider.check(record.state.ticket)));
      } catch (error) {
        if (error instanceof TryGone) return null;
        throw error;
      }
    },

    async image(id) {
      const record = await fresh(id);
      if (!record || record.state.status !== "done") return null;
      return store.blobs.get(record.state.image);
    },

    remove,

    async sweep() {
      const at = now().getTime();
      if (at < nextSweep) return;
      nextSweep = at + SWEEP_INTERVAL_MS;
      for (const id of await store.records.list(TRIES)) {
        try {
          await fresh(id);
        } catch (error) {
          // One unreadable record must not stop the rest from being cleaned up.
          logError("live-sweep", error);
        }
      }
    },

    isPrivate: (hash) => privateBlobs.isPrivate(hash),
  };
}
