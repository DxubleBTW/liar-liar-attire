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
  /**
   * ticket is set when the problem is temporary and the try-on was paid for and may still finish
   * (our own patience ran out, a poll failed, or the finished picture would not download).
   * Checking that ticket again later can still collect the result without paying twice.
   */
  | { status: "failed"; failure: Failure; ticket?: string };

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
  /**
   * reserved: may be charged. spent: finished. refunded: failed, so it counts as free again.
   * discarded: paid, but its saved picture was deleted on purpose (a shopper deleted their live try).
   * It still counts as used. The next identical request buys a new attempt instead of reusing a
   * picture that no longer exists, and the old attempt moves to `retired`.
   */
  state: "reserved" | "spent" | "refunded" | "discarded";
  tryOnId: string | null;
  /** Another worker might already have sent this attempt's create. */
  joined?: true;
  /** Saved result, once we have it. A repeat of the same key returns this and pays nothing. */
  result: { image: ContentHash; mime: "image/jpeg" | "image/png"; capturedAt: string; latencyMs: number } | null;
  /** Earlier paid attempts of this key whose pictures were discarded. Each still counts against the budget. */
  retired?: RetiredAttempt[];
  createdAt: string;
  updatedAt: string;
  /** When the call that got this try-on's id began. A reservation can be much older if an earlier call was cut off. */
  sentAt?: string;
};

export type RetiredAttempt = { attempt: number; purpose: CreditPurpose; tryOnId: string | null };

export type Reservation =
  | { status: "fresh"; entry: LedgerEntry }
  /** Already started or finished earlier. Continue it; do not pay again. */
  | { status: "existing"; entry: LedgerEntry }
  | { status: "blocked"; reason: "total-budget" | "purpose-budget" };

export const idempotencyKey = (key: string, attempt: number): string => `lla-${key.slice(0, 48)}-${attempt}`;

/**
 * The attempt a refund is about, and the try-on it refers to: null when no create got an answer
 * (an upload failed or the create was refused), or the id of a try-on that finished as failed.
 */
export type RefundTarget = { attempt: number; tryOnId: string | null };

/**
 * refunded: that attempt is free again (now or by an earlier identical refund).
 * kept: the refund no longer applies, so nothing changed. The entry moved to another attempt or holds
 * a try-on the caller did not know about; carry on with entry instead of paying again.
 */
export type Refund = { status: "refunded" | "kept"; entry: LedgerEntry };

/** Stops accidental spending. Every paid call must hold a reservation first. */
export interface CreditLedger {
  /**
   * On a refunded or discarded entry this returns "fresh". The attempt goes up only when the last one had a try-on.
   * If nothing is known to have started, the same attempt and so the same Idempotency-Key is used again, because a
   * create from another worker may still be on its way.
   */
  reserve(key: string, purpose: CreditPurpose): Promise<Reservation>;
  /**
   * Ties a started try-on to its attempt and returns the entry as it now is. A refunded attempt with no try-on is taken
   * back, because this one was charged after all. When the entry has moved on to another attempt, nothing changes.
   */
  attachTryOn(key: string, target: { attempt: number; tryOnId: string; sentAt?: string }): Promise<LedgerEntry>;
  settle(key: string, result: NonNullable<LedgerEntry["result"]>): Promise<void>;
  /**
   * Frees a reserved attempt only while the entry is still on target.attempt and holds exactly
   * target.tryOnId. A joined attempt needs a confirmed failed try-on before it can be freed.
   */
  refund(key: string, target: RefundTarget): Promise<Refund>;
  /**
   * Marks every spent entry whose result is this picture as discarded, because the picture is being
   * deleted on purpose. Returns how many entries changed.
   */
  discard(image: ContentHash): Promise<number>;
  find(key: string): Promise<LedgerEntry | null>;
  findByTryOn(tryOnId: string): Promise<LedgerEntry | null>;
  summary(): Promise<{ budget: number; used: number; left: number; byPurpose: Record<CreditPurpose, { planned: number; used: number }> }>;
}
