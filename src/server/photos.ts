/** The photo each person starts from. */
import { mkdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import type { ContentHash } from "@/core/domain";
import { DRAWN_PEOPLE, FICTIONAL_PEOPLE, OWN_PHOTO } from "@/core/people";
import { photoOf, seedOf } from "@/sample/scenario";
import { getMannequin } from "@/sim/people";
import { renderPerson } from "@/sim/render";
import { readAsset } from "./assets";
import type { BlobStore, ImageInput } from "./contracts";
import { encodeJpeg } from "./images/encode";
import { sha256Hex } from "./store/memory-store";

export interface PhotoSource {
  photo(personId: string): Promise<ImageInput | null>;
}

const kept = new Map<string, Promise<ImageInput>>();
const once = (id: string, make: () => Promise<ImageInput>): Promise<ImageInput> => {
  let photo = kept.get(id);
  if (!photo) {
    photo = make();
    kept.set(id, photo);
    photo.catch(() => kept.delete(id));
  }
  return photo;
};
const jpeg = (bytes: Uint8Array): ImageInput => ({ bytes, mime: "image/jpeg", hash: sha256Hex(bytes) });

/** Read every time, so a photo that was deleted is gone at once. */
async function ownPhoto(file: string): Promise<ImageInput | null> {
  try {
    return jpeg(new Uint8Array(await readFile(file)));
  } catch {
    return null;
  }
}

async function drawnPhoto(id: string): Promise<ImageInput> {
  return jpeg(await encodeJpeg(renderPerson(getMannequin(id), photoOf(id), seedOf(id)), 92));
}

/** Photos of real people who agreed to a check. They live beside the saved results, never in the repo. */
export const ownPhotoFolder = (dataDir: string): string => path.join(dataDir, "own-photos");

/** Saves a prepared photo under its person id. False when another photo already has that name: an old check may still show it. */
export async function keepOwnPhoto(folder: string, personId: string, bytes: Uint8Array): Promise<boolean> {
  if (!OWN_PHOTO.test(personId)) throw new Error("That is not a name for an own photo.");
  await mkdir(folder, { recursive: true });
  const file = path.join(folder, `${personId}.jpg`);
  try {
    await writeFile(file, bytes, { flag: "wx" });
    return true;
  } catch (error) {
    if (typeof error !== "object" || error === null || !("code" in error) || error.code !== "EEXIST") throw error;
    return Buffer.compare(await readFile(file), bytes) === 0;
  }
}

/** Mannequins are drawn, fictional people and own photos are files, and uploads are looked up by hash. */
export function createPhotoSource(options: { uploads: { blobs: BlobStore; hashOf(personId: string): Promise<ContentHash | null> } | null; assets?: string; own?: string }): PhotoSource {
  const { assets } = options;
  const shipped = async (file: string): Promise<Uint8Array> => (assets === undefined ? readAsset(`people/${file}`) : new Uint8Array(await readFile(path.join(assets, file))));
  return {
    async photo(personId) {
      if (DRAWN_PEOPLE.some((p) => p.id === personId)) return once(personId, () => drawnPhoto(personId));
      if (FICTIONAL_PEOPLE.some((p) => p.id === personId)) return once(personId, async () => jpeg(await shipped(`${personId}.jpg`)));
      if (OWN_PHOTO.test(personId)) return options.own === undefined ? null : ownPhoto(path.join(options.own, `${personId}.jpg`));
      const hash = await options.uploads?.hashOf(personId);
      const blob = hash ? await options.uploads!.blobs.get(hash) : null;
      return blob && hash ? { ...blob, hash } : null;
    },
  };
}
