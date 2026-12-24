/**
 * Store on the local disk.
 *   <root>/blobs/<sha256>.jpg|png          original bytes, unchanged
 *   <root>/records/<collection>/<id>.json  small JSON records
 * Writes go to a temp file in the same folder and are then renamed into place, so a reader never
 * sees half a file. update() holds a per-record lock inside this process and a lock file across
 * processes.
 */
import { randomBytes } from "node:crypto";
import { mkdir, open, readdir, readFile, rename, stat, unlink } from "node:fs/promises";
import path from "node:path";
import type { ContentHash } from "@/core/domain";
import type { BlobStore, RecordStore } from "@/server/contracts";
import {
  assertHash,
  assertName,
  createSerialiser,
  isName,
  sha256Hex,
  toJsonText,
  type ImageMime,
  type Store,
} from "./memory-store";

const LOCK_STALE_MS = 30_000;
const LOCK_GIVE_UP_MS = 10_000;
const RENAME_TRIES = 10;
const EXTENSIONS: Record<ImageMime, string> = { "image/jpeg": "jpg", "image/png": "png" };
const MIMES: ImageMime[] = ["image/jpeg", "image/png"];

const sleep = (ms: number): Promise<void> => new Promise((resolve) => setTimeout(resolve, ms));

function errorCode(error: unknown): string | undefined {
  if (typeof error === "object" && error !== null && "code" in error && typeof error.code === "string") {
    return error.code;
  }
  return undefined;
}

/** Windows briefly refuses renames and reads while another handle has the file open. */
const isBusy = (error: unknown): boolean => {
  const code = errorCode(error);
  return code === "EPERM" || code === "EBUSY" || code === "EACCES";
};

async function retryWhileBusy<T>(task: () => Promise<T>): Promise<T> {
  for (let attempt = 1; ; attempt++) {
    try {
      return await task();
    } catch (error) {
      if (!isBusy(error) || attempt >= RENAME_TRIES) throw error;
      await sleep(10 * attempt);
    }
  }
}

async function readIfExists(file: string): Promise<Buffer | null> {
  try {
    return await retryWhileBusy(() => readFile(file));
  } catch (error) {
    if (errorCode(error) === "ENOENT") return null;
    throw error;
  }
}

async function removeIfExists(file: string): Promise<void> {
  try {
    await retryWhileBusy(() => unlink(file));
  } catch (error) {
    if (errorCode(error) !== "ENOENT") throw error;
  }
}

const uniqueSuffix = (): string => `${process.pid}-${randomBytes(6).toString("hex")}`;

/** Write to a temp file in the target folder, flush it, then rename over the target. */
async function writeAtomic(file: string, data: Uint8Array | string): Promise<void> {
  const dir = path.dirname(file);
  await mkdir(dir, { recursive: true });
  const temp = path.join(dir, `.${path.basename(file)}.${uniqueSuffix()}.tmp`);
  try {
    const handle = await open(temp, "wx");
    try {
      await handle.writeFile(data);
      await handle.sync();
    } finally {
      await handle.close();
    }
    await retryWhileBusy(() => rename(temp, file));
  } catch (error) {
    await removeIfExists(temp).catch(() => undefined);
    throw error;
  }
}

/**
 * Two processes may both decide a lock is stale. Renaming it first means only one of them wins, and if
 * the file it moved turns out to be a new lock taken meanwhile, that lock is put straight back.
 */
async function breakStaleLock(lockFile: string): Promise<void> {
  const aside = `${lockFile}.${uniqueSuffix()}.stale`;
  try {
    await rename(lockFile, aside);
  } catch (error) {
    if (errorCode(error) === "ENOENT" || isBusy(error)) return;
    throw error;
  }
  const age = await stat(aside).then((s) => Date.now() - s.mtimeMs);
  if (age > LOCK_STALE_MS) await removeIfExists(aside);
  else await rename(aside, lockFile);
}

/** Hold a lock file made with "wx" while task runs. Locks older than 30 s are treated as crashed. */
async function withLockFile<T>(lockFile: string, task: () => Promise<T>): Promise<T> {
  await mkdir(path.dirname(lockFile), { recursive: true });
  const token = uniqueSuffix();
  const started = Date.now();
  for (let attempt = 1; ; attempt++) {
    try {
      const handle = await open(lockFile, "wx");
      try {
        await handle.writeFile(`${token} ${new Date().toISOString()}`);
      } finally {
        await handle.close();
      }
      break;
    } catch (error) {
      const code = errorCode(error);
      // EPERM can mean the previous holder's lock file is still being deleted on Windows.
      if (code !== "EEXIST" && !isBusy(error)) throw error;
    }
    const age = await stat(lockFile).then(
      (s) => Date.now() - s.mtimeMs,
      () => 0,
    );
    if (age > LOCK_STALE_MS) {
      await breakStaleLock(lockFile);
      continue;
    }
    if (Date.now() - started >= LOCK_GIVE_UP_MS) {
      throw new Error(`Gave up waiting for lock ${lockFile} after ${LOCK_GIVE_UP_MS / 1000} s. Another process may be stuck.`);
    }
    await sleep(Math.min(5 * attempt, 50) + Math.random() * 10);
  }
  try {
    return await task();
  } finally {
    // Only remove the lock if it is still ours; a slow task may have had it broken as stale.
    const held = await readIfExists(lockFile).catch(() => null);
    if (held?.toString("utf8").startsWith(`${token} `)) await removeIfExists(lockFile);
  }
}

function createBlobStore(dir: string): BlobStore {
  const fileFor = (hash: ContentHash, mime: ImageMime): string => path.join(/*turbopackIgnore: true*/ dir, `${hash}.${EXTENSIONS[mime]}`);

  /** Bytes of the stored file for this hash, but only if they still match the hash. */
  async function findIntact(hash: ContentHash): Promise<{ bytes: Uint8Array; mime: ImageMime } | null> {
    for (const mime of MIMES) {
      const bytes = await readIfExists(fileFor(hash, mime));
      if (bytes && sha256Hex(bytes) === hash) return { bytes: new Uint8Array(bytes), mime };
    }
    return null;
  }

  return {
    async put(bytes, mime) {
      const hash = sha256Hex(bytes);
      if (await findIntact(hash)) return hash;
      await writeAtomic(fileFor(hash, mime), bytes);
      return hash;
    },
    async get(hash) {
      return findIntact(assertHash(hash));
    },
    async delete(hash) {
      const checked = assertHash(hash);
      for (const mime of MIMES) await removeIfExists(fileFor(checked, mime));
    },
  };
}

function createRecordStore(dir: string): RecordStore {
  const serial = createSerialiser();
  const folderFor = (collection: string): string => {
    assertName("collection", collection);
    return path.join(dir, collection);
  };
  const fileFor = (collection: string, id: string): string => {
    const folder = folderFor(collection);
    assertName("id", id);
    return path.join(folder, `${id}.json`);
  };

  async function readRecord(collection: string, id: string): Promise<unknown | null> {
    const bytes = await readIfExists(fileFor(collection, id));
    if (bytes === null) return null;
    try {
      return JSON.parse(bytes.toString("utf8"));
    } catch (error) {
      const why = error instanceof Error ? error.message : String(error);
      throw new Error(`Record ${collection}/${id} is corrupt and cannot be read (${why}). Fix or remove the file by hand.`);
    }
  }

  /** In-process queue first, then the lock file, so one process never races itself on the lock. */
  function locked<T>(collection: string, id: string, task: () => Promise<T>): Promise<T> {
    const file = fileFor(collection, id);
    return serial(`${collection}/${id}`, () => withLockFile(path.join(path.dirname(file), `${id}.lock`), task));
  }

  return {
    read: readRecord,
    async write(collection, id, value) {
      const text = toJsonText(value);
      await locked(collection, id, () => writeAtomic(fileFor(collection, id), text));
    },
    async list(collection) {
      const folder = folderFor(collection);
      let names: string[];
      try {
        names = await readdir(folder);
      } catch (error) {
        if (errorCode(error) === "ENOENT") return [];
        throw error;
      }
      return names
        .filter((name) => name.endsWith(".json"))
        .map((name) => name.slice(0, -".json".length))
        .filter(isName);
    },
    async delete(collection, id) {
      await locked(collection, id, () => removeIfExists(fileFor(collection, id)));
    },
    async update(collection, id, change) {
      fileFor(collection, id);
      return locked(collection, id, async () => {
        const next = await change(await readRecord(collection, id));
        await writeAtomic(fileFor(collection, id), toJsonText(next));
        return next;
      });
    },
  };
}

export function createFileStore(root: string): Store {
  const base = path.resolve(root);
  return {
    blobs: createBlobStore(path.join(base, "blobs")),
    records: createRecordStore(path.join(base, "records")),
  };
}
