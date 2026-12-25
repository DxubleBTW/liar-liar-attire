/**
 * The replay pack: real Clothsy results we already paid for, kept in assets/replay so the app can play them back
 * with no key and no credit. index.json lists them, and each picture is stored unchanged under its own SHA-256.
 */
import { readFile } from "node:fs/promises";
import path from "node:path";
import { z } from "zod";
import { PRODUCTS } from "@/catalog/products";
import { ContentHashSchema, GarmentRefSchema, type ContentHash, type GarmentRef } from "@/core/domain";
import { SENT_PEOPLE } from "@/core/people";
import { SHIRT_VERSION, type ShirtVersion } from "@/core/shirt/design";
import type { BlobStore } from "./contracts";
import type { ReplayEntry } from "./providers/replay";
import { sha256Hex } from "./store/memory-store";

export const REPLAY_INDEX_FILE = "index.json";

const EXTENSION = { "image/jpeg": "jpg", "image/png": "png" } as const;
type ImageMime = keyof typeof EXTENSION;

/** Only "<sha256>.jpg" or "<sha256>.png", so a name in the index can never point outside the folder. */
const FILE_NAME = /^[a-f0-9]{64}\.(jpg|png)$/;

export const replayFileName = (hash: ContentHash, mime: ImageMime): string => `${hash}.${EXTENSION[mime]}`;
const hashOfFile = (file: string): string => file.slice(0, 64);

export const ReplayPackEntrySchema = z
  .object({
    requestKey: ContentHashSchema,
    tryOnId: z.string().min(1),
    capturedAt: z.iso.datetime(),
    latencyMs: z.number().nonnegative(),
    mime: z.enum(["image/jpeg", "image/png"]),
    file: z.string().regex(FILE_NAME),
    garment: GarmentRefSchema,
    personId: z.string().min(1),
    repeat: z.number().int().min(1),
    /** Which edition of the test shirt this is. Not used for products. */
    shirtVersion: z.enum(["1", "2"]).default("1"),
  })
  .refine((entry) => entry.file.endsWith(`.${EXTENSION[entry.mime]}`), { message: "The file extension must match the mime type.", path: ["file"] });
export type ReplayPackEntry = z.infer<typeof ReplayPackEntrySchema>;

export const ReplayIndexSchema = z
  .object({ version: z.literal(1), entries: z.array(ReplayPackEntrySchema) })
  .refine((index) => new Set(index.entries.map((e) => e.requestKey)).size === index.entries.length, { message: "Each request key may appear only once." });
export type ReplayIndex = z.infer<typeof ReplayIndexSchema>;

function isMissing(error: unknown): boolean {
  const code = typeof error === "object" && error !== null && "code" in error ? error.code : undefined;
  return code === "ENOENT" || code === "ENOTDIR";
}

type ReadFile = (file: string) => Promise<Uint8Array>;
const fromFolder = (folder: string): ReadFile => async (file) => new Uint8Array(await readFile(path.join(folder, file)));

/** A missing folder or index is an empty pack. A broken index stops everything, so it gets fixed rather than ignored. */
export async function readReplayIndex(folder: string, read: ReadFile = fromFolder(folder)): Promise<ReplayIndex> {
  const file = path.join(folder, REPLAY_INDEX_FILE);
  let text: string;
  try {
    text = new TextDecoder().decode(await read(REPLAY_INDEX_FILE));
  } catch (error) {
    if (isMissing(error)) return { version: 1, entries: [] };
    throw error;
  }
  let raw: unknown;
  try {
    raw = JSON.parse(text);
  } catch {
    throw new Error(`The replay index ${file} is not valid JSON. Fix or remove it by hand.`);
  }
  const parsed = ReplayIndexSchema.safeParse(raw);
  if (!parsed.success) throw new Error(`The replay index ${file} does not match its schema: ${z.prettifyError(parsed.error)}`);
  return parsed.data;
}

/** What a replay audit can ask for. Ids are in catalog and people order. */
export interface ReplaySummary {
  productIds: string[];
  personIds: string[];
  /** The largest saved repeat of any product. */
  repeats: number;
  /** The newest edition of the test shirt in the pack. People who only wore an older one are left out. */
  shirtVersion: ShirtVersion;
  /** Earliest and latest capturedAt of the entries counted here. */
  from: string;
  to: string;
}

/** The engine dresses every person in this design first and measures products against it. */
const RULER: GarmentRef = { kind: "test-shirt", id: "blocks" };
const PEOPLE = SENT_PEOPLE.map((p) => p.id);

export interface ReplayPack {
  /** What createReplayProvider needs: the saved try-on for a request key, or null. */
  find(key: ContentHash): Promise<ReplayEntry | null>;
  /** The products and people with intact saved results, or null when no audit could use them. Throws on a broken index. */
  summary(): Promise<ReplaySummary | null>;
  /** Read-only. Serves only files whose bytes still match their name. */
  readonly blobs: BlobStore;
}

export function createReplayPack(folder: string, options: { warn?: (message: string) => void; read?: ReadFile } = {}): ReplayPack {
  const read = options.read ?? fromFolder(folder);
  const warn = options.warn ?? ((message: string) => console.warn(message));
  const warned = new Set<string>();
  let index: Promise<ReplayIndex> | undefined;

  const load = (): Promise<ReplayIndex> => {
    if (!index) {
      const loading = readReplayIndex(folder, read);
      // A failed read is tried again next time, so fixing the file by hand is enough.
      loading.catch(() => {
        if (index === loading) index = undefined;
      });
      index = loading;
    }
    return index;
  };

  const warnOnce = (file: string, message: string): void => {
    if (warned.has(file)) return;
    warned.add(file);
    warn(message);
  };

  /** The bytes of an entry's file, or null with a warning when the file is gone or was changed. */
  async function readIntact(entry: ReplayPackEntry): Promise<{ bytes: Uint8Array; mime: ImageMime } | null> {
    let bytes: Uint8Array;
    try {
      bytes = await read(entry.file);
    } catch (error) {
      if (!isMissing(error)) throw error;
      warnOnce(entry.file, `Replay pack: ${entry.file} is missing, so this saved try-on is skipped.`);
      return null;
    }
    if (sha256Hex(bytes) !== hashOfFile(entry.file)) {
      warnOnce(entry.file, `Replay pack: ${entry.file} does not match its own name, so it was changed after it was saved. It is skipped.`);
      return null;
    }
    return { bytes, mime: entry.mime };
  }

  const readOnly = async (): Promise<never> => {
    throw new Error("The replay pack is read-only.");
  };

  return {
    async find(key) {
      const entry = (await load()).entries.find((e) => e.requestKey === key);
      if (!entry || !(await readIntact(entry))) return null;
      return { tryOnId: entry.tryOnId, capturedAt: entry.capturedAt, latencyMs: entry.latencyMs, image: hashOfFile(entry.file) };
    },
    async summary() {
      const { entries } = await load();
      const intact = async (entry: ReplayPackEntry): Promise<boolean> => (await readIntact(entry)) !== null;
      const counted: ReplayPackEntry[] = [];
      // Products are measured against the test shirt on the same person, so without it a person has nothing to offer.
      const personIds: string[] = [];
      const isRuler = (e: ReplayPackEntry): boolean => e.garment.kind === RULER.kind && e.garment.id === RULER.id && e.repeat === 1;
      const shirtVersion = entries.some((e) => isRuler(e) && e.shirtVersion === SHIRT_VERSION) ? SHIRT_VERSION : "1";
      for (const id of PEOPLE) {
        const ruler = entries.find((e) => e.personId === id && isRuler(e) && e.shirtVersion === shirtVersion);
        if (ruler && (await intact(ruler))) {
          personIds.push(id);
          counted.push(ruler);
        }
      }
      const products = new Set<string>();
      for (const entry of entries) {
        if (entry.garment.kind !== "product" || !personIds.includes(entry.personId) || !PRODUCTS.some((p) => p.id === entry.garment.id)) continue;
        if (!(await intact(entry))) continue;
        products.add(entry.garment.id);
        counted.push(entry);
      }
      const productIds = PRODUCTS.map((p) => p.id).filter((id) => products.has(id));
      if (productIds.length === 0) return null;
      // Compared as times, because the schema allows any number of decimals and text order would then be wrong.
      const times = counted.map((e) => e.capturedAt).sort((a, b) => Date.parse(a) - Date.parse(b));
      const repeats = Math.max(...counted.filter((e) => e.garment.kind === "product").map((e) => e.repeat));
      return { productIds, personIds, repeats, shirtVersion, from: times[0] ?? "", to: times.at(-1) ?? "" };
    },
    blobs: {
      put: readOnly,
      delete: readOnly,
      async get(hash) {
        const entry = (await load()).entries.find((e) => hashOfFile(e.file) === hash);
        return entry ? readIntact(entry) : null;
      },
    },
  };
}
