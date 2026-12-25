/**
 * In-memory store with the same behaviour as the file store. Used by tests and short-lived tools.
 * Also holds the small helpers both stores share.
 */
import { createHash } from "node:crypto";
import { ContentHashSchema, type ContentHash } from "@/core/domain";
import type { BlobStore, RecordStore } from "@/server/contracts";

export interface Store {
  blobs: BlobStore;
  records: RecordStore;
  /** Set when everything here disappears by itself after this many hours. */
  keepsForHours?: number;
}

export type ImageMime = "image/jpeg" | "image/png";

const NAME = /^[a-z0-9][a-z0-9_-]{0,127}$/;

export const isName = (value: unknown): value is string => typeof value === "string" && NAME.test(value);

/** Collection and id names end up in file paths, so only a small safe alphabet is allowed. */
export function assertName(kind: "collection" | "id", value: string): void {
  if (!isName(value)) {
    throw new Error(`Invalid record ${kind} name ${JSON.stringify(value)}: use 1-128 of a-z, 0-9, "_" or "-", starting with a letter or digit.`);
  }
}

export function assertHash(hash: string): ContentHash {
  const parsed = ContentHashSchema.safeParse(hash);
  if (!parsed.success) throw new Error(`Invalid blob hash ${JSON.stringify(hash)}: expected 64 lowercase hex characters.`);
  return parsed.data;
}

export const sha256Hex = (bytes: Uint8Array): ContentHash => createHash("sha256").update(bytes).digest("hex");

/** JSON text for a record value. Throws for values JSON cannot hold, such as undefined. */
export function toJsonText(value: unknown): string {
  const text = JSON.stringify(value, null, 2);
  if (typeof text !== "string") throw new Error("Record value cannot be stored as JSON.");
  return text;
}

/**
 * Runs tasks with the same key one after another, in call order, inside this process.
 * A failing task does not block the ones after it.
 */
export function createSerialiser(): <T>(key: string, task: () => Promise<T>) => Promise<T> {
  const tails = new Map<string, Promise<void>>();
  return <T>(key: string, task: () => Promise<T>): Promise<T> => {
    const previous = tails.get(key) ?? Promise.resolve();
    const run = previous.then(task);
    const tail = run.then(
      () => undefined,
      () => undefined,
    );
    tails.set(key, tail);
    void tail.then(() => {
      if (tails.get(key) === tail) tails.delete(key);
    });
    return run;
  };
}

export function createMemoryStore(): Store {
  const blobMap = new Map<ContentHash, { bytes: Uint8Array; mime: ImageMime }>();
  const collections = new Map<string, Map<string, string>>();
  const serial = createSerialiser();

  const blobs: BlobStore = {
    async put(bytes, mime) {
      const hash = sha256Hex(bytes);
      if (!blobMap.has(hash)) blobMap.set(hash, { bytes: Uint8Array.from(bytes), mime });
      return hash;
    },
    async get(hash) {
      const found = blobMap.get(assertHash(hash));
      return found ? { bytes: Uint8Array.from(found.bytes), mime: found.mime } : null;
    },
    async delete(hash) {
      blobMap.delete(assertHash(hash));
    },
  };

  const checked = (collection: string, id?: string): void => {
    assertName("collection", collection);
    if (id !== undefined) assertName("id", id);
  };
  const readNow = (collection: string, id: string): unknown | null => {
    const text = collections.get(collection)?.get(id);
    return text === undefined ? null : JSON.parse(text);
  };
  const writeNow = (collection: string, id: string, value: unknown): void => {
    const text = toJsonText(value);
    let records = collections.get(collection);
    if (!records) {
      records = new Map();
      collections.set(collection, records);
    }
    records.set(id, text);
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
      return [...(collections.get(collection)?.keys() ?? [])];
    },
    async delete(collection, id) {
      checked(collection, id);
      await serial(`${collection}/${id}`, async () => {
        collections.get(collection)?.delete(id);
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

  return { blobs, records };
}
