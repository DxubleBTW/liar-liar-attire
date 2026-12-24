/**
 * The seams between our app and the outside: try-on providers, storage and paid credits.
 * Implementations live beside this file. Nothing else in the app talks to Clothsy or the disk.
 */
import type { ContentHash, Failure, GarmentRef, Mode, Source } from "@/core/domain";

export interface ImageInput {
  bytes: Uint8Array;
  mime: "image/jpeg" | "image/png";
  hash: ContentHash;
}

export interface TryOnRequest {
  personId: string;
  garment: GarmentRef;
  /** 1 for the first try. Repeats of the same pair must be separate paid try-ons. */
  repeat: number;
  person: ImageInput;
  garmentImage: ImageInput;
  /** Up to 120 characters. Tells the engine what the garment is. */
  title: string;
  /** Which part of the credit plan this belongs to. */
  purpose: CreditPurpose;
}

export type TryOnOutcome =
  | { status: "success"; bytes: Uint8Array; mime: "image/jpeg" | "image/png"; source: Source; latencyMs: number }
  | { status: "failed"; failure: Failure };

export type TryOnProgress = { status: "pending"; ticket: string } | { status: "finished"; outcome: TryOnOutcome };

/**
 * start() must be safe to repeat: the same request never pays twice.
 * check() is one short poll, so a page can drive a long try-on without holding a request open.
 */
export interface TryOnProvider {
  readonly mode: Mode;
  start(request: TryOnRequest): Promise<TryOnProgress>;
  check(ticket: string): Promise<TryOnProgress>;
}

/** Original image bytes, stored unchanged under their own SHA-256. */
export interface BlobStore {
  put(bytes: Uint8Array, mime: "image/jpeg" | "image/png"): Promise<ContentHash>;
  get(hash: ContentHash): Promise<{ bytes: Uint8Array; mime: "image/jpeg" | "image/png" } | null>;
  delete(hash: ContentHash): Promise<void>;
}

/** Small JSON records grouped by collection. Reads return unknown: callers parse with a schema. */
export interface RecordStore {
  read(collection: string, id: string): Promise<unknown | null>;
  write(collection: string, id: string, value: unknown): Promise<void>;
  list(collection: string): Promise<string[]>;
  delete(collection: string, id: string): Promise<void>;
  /** Read, change and write one record with no other update() on it in between. Returns the new value. */
  update<T>(collection: string, id: string, change: (current: unknown | null) => T | Promise<T>): Promise<T>;
}

// ------------------------------------------------------------------ credits
export const CREDIT_PLAN = {
  "first-test": 6,
  calibration: 30,
  demo: 30,
  products: 14,
  reserve: 20,
} as const;
export type CreditPurpose = keyof typeof CREDIT_PLAN;

export type LedgerEntry = {
  /** Hash of everything that makes this try-on unique. */
  key: string;
  /**
   * Starts at 1. Clothsy returns the same failed try-on when a key is reused, so a new try after a
   * refund needs a new Idempotency-Key. The key we send is idempotencyKey(key, attempt).
   */
  attempt: number;
  purpose: CreditPurpose;
  /** reserved: may be charged. spent: finished. refunded: failed, so it counts as free again. */
  state: "reserved" | "spent" | "refunded";
  tryOnId: string | null;
  /** Saved result, once we have it. A repeat of the same key returns this and pays nothing. */
  result: { image: ContentHash; mime: "image/jpeg" | "image/png"; capturedAt: string; latencyMs: number } | null;
  createdAt: string;
  updatedAt: string;
};

export type Reservation =
  | { status: "fresh"; entry: LedgerEntry }
  /** Already started or finished earlier. Continue it; do not pay again. */
  | { status: "existing"; entry: LedgerEntry }
  | { status: "blocked"; reason: "total-budget" | "purpose-budget" };

export const idempotencyKey = (key: string, attempt: number): string => `lla-${key.slice(0, 48)}-${attempt}`;

/** Stops accidental spending. Every paid call must hold a reservation first. */
export interface CreditLedger {
  /** On a refunded entry this starts the next attempt and returns "fresh". */
  reserve(key: string, purpose: CreditPurpose): Promise<Reservation>;
  attachTryOn(key: string, tryOnId: string): Promise<void>;
  settle(key: string, result: NonNullable<LedgerEntry["result"]>): Promise<void>;
  refund(key: string): Promise<void>;
  find(key: string): Promise<LedgerEntry | null>;
  findByTryOn(tryOnId: string): Promise<LedgerEntry | null>;
  summary(): Promise<{ budget: number; used: number; left: number; byPurpose: Record<CreditPurpose, { planned: number; used: number }> }>;
}
