/**
 * Checks and pictures in one small SQL database, for the public site: a single copy of the app owns the database, so
 * every read sees the last write. A check goes after a week, or sooner when the pictures would take too much room.
 * What was paid for stays: the credit ledger, the counts per day, and every picture the ledger points to.
 */
import type { ContentHash } from "@/core/domain";
import type { BlobStore, RecordStore } from "@/server/contracts";
import { assertHash, assertName, createSerialiser, sha256Hex, type ImageMime, type Store } from "./memory-store";

/** The part of Cloudflare's SqlStorage we use. node:sqlite can stand in for it. */
export interface SqlDatabase {
  exec(query: string, ...values: (string | number | ArrayBuffer)[]): { toArray(): Record<string, unknown>[] };
}

const HOUR = 3_600_000;
export const KEEPS_FOR_HOURS = 7 * 24;
const KEEPS_FOR_MS = KEEPS_FOR_HOURS * HOUR;
/** The free plan stops writes at 1 GB, so old checks go well before that. */
const MAX_PICTURE_BYTES = 500 * 1024 * 1024;
const SWEEP_EVERY_MS = 10 * 60_000;
/** Forgetting one of these could buy the same try-on twice, or start a day's allowance again. */
const KEPT_RECORD = "collection IN ('ledger', 'daily-caps')";
const PAID_PICTURE = "EXISTS (SELECT 1 FROM records WHERE collection = 'ledger' AND instr(records.body, pictures.hash) > 0)";

export function createSqlStore(db: SqlDatabase, options: { now?: () => number; maxPictureBytes?: number } = {}): Store {
  const { now = Date.now, maxPictureBytes = MAX_PICTURE_BYTES } = options;
  db.exec("CREATE TABLE IF NOT EXISTS records (collection TEXT NOT NULL, id TEXT NOT NULL, body TEXT NOT NULL, made_at INTEGER NOT NULL, PRIMARY KEY (collection, id))");
  db.exec("CREATE TABLE IF NOT EXISTS pictures (hash TEXT PRIMARY KEY, mime TEXT NOT NULL, bytes BLOB NOT NULL, size INTEGER NOT NULL, kept_at INTEGER NOT NULL)");
  const serial = createSerialiser();
  const number = (query: string): number => Number(db.exec(query).toArray()[0]?.n ?? 0);
  let held = number("SELECT SUM(size) AS n FROM pictures");
  let sweptAt = Number.NEGATIVE_INFINITY;

  /**
   * A picture counts from the last time a check needed it and a check from when it was made. So one cut-off serves both:
   * a check that stays never loses a picture.
   */
  const forget = (before: number): void => {
    db.exec(`DELETE FROM records WHERE made_at < ? AND NOT ${KEPT_RECORD}`, before);
    db.exec(`DELETE FROM pictures WHERE kept_at < ? AND NOT ${PAID_PICTURE}`, before);
    held = number("SELECT SUM(size) AS n FROM pictures");
  };
  const sweep = (): void => {
    if (now() - sweptAt >= SWEEP_EVERY_MS) {
      sweptAt = now();
      forget(now() - KEEPS_FOR_MS);
    }
    while (held > maxPictureBytes) {
      const oldest = db.exec(`SELECT MIN(kept_at) AS n FROM pictures WHERE NOT ${PAID_PICTURE}`).toArray()[0]?.n;
      if (typeof oldest !== "number") return;
      forget(oldest + HOUR);
    }
  };

  const blobs: BlobStore = {
    async put(bytes, mime) {
      const hash = sha256Hex(bytes);
      const known = db.exec("SELECT size FROM pictures WHERE hash = ?", hash).toArray().length > 0;
      if (known) db.exec("UPDATE pictures SET kept_at = ? WHERE hash = ?", now(), hash);
      else {
        db.exec("INSERT INTO pictures (hash, mime, bytes, size, kept_at) VALUES (?, ?, ?, ?, ?)", hash, mime, Uint8Array.from(bytes).buffer, bytes.length, now());
        held += bytes.length;
      }
      sweep();
      return hash;
    },
    async get(hash) {
      const row = db.exec(`SELECT mime, bytes FROM pictures WHERE hash = ? AND (kept_at >= ? OR ${PAID_PICTURE})`, assertHash(hash), now() - KEEPS_FOR_MS).toArray()[0];
      return row ? { bytes: Uint8Array.from(new Uint8Array(row.bytes as ArrayBuffer)), mime: row.mime as ImageMime } : null;
    },
    async delete(hash: ContentHash) {
      db.exec("DELETE FROM pictures WHERE hash = ?", assertHash(hash));
      held = number("SELECT SUM(size) AS n FROM pictures");
    },
  };

  const checked = (collection: string, id?: string): void => {
    assertName("collection", collection);
    if (id !== undefined) assertName("id", id);
  };
  const readNow = (collection: string, id: string): unknown | null => {
    const row = db.exec(`SELECT body FROM records WHERE collection = ? AND id = ? AND (made_at >= ? OR ${KEPT_RECORD})`, collection, id, now() - KEEPS_FOR_MS).toArray()[0];
    return row ? JSON.parse(row.body as string) : null;
  };
  const writeNow = (collection: string, id: string, value: unknown): void => {
    const text = JSON.stringify(value);
    if (typeof text !== "string") throw new Error("Record value cannot be stored as JSON.");
    sweep();
    // A change does not make a check younger. One whose time is up starts again.
    db.exec(
      "INSERT INTO records (collection, id, body, made_at) VALUES (?, ?, ?, ?) ON CONFLICT (collection, id) DO UPDATE SET body = excluded.body, made_at = CASE WHEN made_at < ? THEN excluded.made_at ELSE made_at END",
      collection, id, text, now(), now() - KEEPS_FOR_MS,
    );
  };

  const records: RecordStore = {
    async read(collection, id) {
      checked(collection, id);
      return readNow(collection, id);
    },
    async write(collection, id, value) {
      checked(collection, id);
      await serial(`${collection}/${id}`, async () => writeNow(collection, id, value));
    },
    async list(collection) {
      checked(collection);
      return db.exec(`SELECT id FROM records WHERE collection = ? AND (made_at >= ? OR ${KEPT_RECORD})`, collection, now() - KEEPS_FOR_MS).toArray().map((row) => row.id as string);
    },
    async delete(collection, id) {
      checked(collection, id);
      await serial(`${collection}/${id}`, async () => {
        db.exec("DELETE FROM records WHERE collection = ? AND id = ?", collection, id);
      });
    },
    async update(collection, id, change) {
      checked(collection, id);
      return serial(`${collection}/${id}`, async () => {
        const next = await change(readNow(collection, id));
        writeNow(collection, id, next);
        return next;
      });
    },
  };

  return { blobs, records, keepsForHours: KEEPS_FOR_HOURS };
}
