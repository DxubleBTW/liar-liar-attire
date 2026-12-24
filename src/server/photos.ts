/** The photo each person starts from. */
import { readFile } from "node:fs/promises";
import path from "node:path";
import sharp from "sharp";
import type { ContentHash } from "@/core/domain";
import { DRAWN_PEOPLE, FICTIONAL_PEOPLE } from "@/core/people";
import { photoOf, seedOf } from "@/sample/scenario";
import { getMannequin } from "@/sim/people";
import { renderPerson } from "@/sim/render";
import type { BlobStore, ImageInput } from "./contracts";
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

async function drawnPhoto(id: string): Promise<ImageInput> {
  const { width, height, data } = renderPerson(getMannequin(id), photoOf(id), seedOf(id));
  return jpeg(new Uint8Array(await sharp(data, { raw: { width, height, channels: 4 } }).removeAlpha().jpeg({ quality: 92 }).toBuffer()));
}

/** Mannequins are drawn, fictional people are files, and uploads are looked up by hash. */
export function createPhotoSource(options: { uploads: { blobs: BlobStore; hashOf(personId: string): Promise<ContentHash | null> } | null; assets?: string }): PhotoSource {
  const folder = options.assets ?? path.join(process.cwd(), "assets", "people");
  return {
    async photo(personId) {
      if (DRAWN_PEOPLE.some((p) => p.id === personId)) return once(personId, () => drawnPhoto(personId));
      if (FICTIONAL_PEOPLE.some((p) => p.id === personId)) return once(personId, async () => jpeg(new Uint8Array(await readFile(path.join(folder, `${personId}.jpg`)))));
      const hash = await options.uploads?.hashOf(personId);
      const blob = hash ? await options.uploads!.blobs.get(hash) : null;
      return blob && hash ? { ...blob, hash } : null;
    },
  };
}
