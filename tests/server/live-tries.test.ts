import { describe, expect, it, vi } from "vitest";
import { createApp } from "@/server/app";
import { createLedger } from "@/server/ledger";
import { createPrivateBlobs } from "@/server/live-tries";
import { getImage } from "@/server/routes/pictures";
import { createMemoryStore, sha256Hex } from "@/server/store/memory-store";

const bytes = Uint8Array.of(1, 2, 3);
const hash = sha256Hex(bytes);

function setup() {
  const store = createMemoryStore();
  const privateBlobs = createPrivateBlobs(store, createLedger(store.records, { budget: 1 }));
  const app = createApp({ store, env: {} });
  const read = () => getImage(app)(new Request("http://localhost/api/images/" + hash), Promise.resolve({ hash }));
  return { store, privateBlobs, read };
}

describe("private writes", () => {
  it.each(["photo", "result"])("hides a %s even during the first byte write", async (kind) => {
    const { store, privateBlobs, read } = setup();
    const put = store.blobs.put;
    store.blobs.put = async (data, mime) => {
      const saved = await put(data, mime);
      expect((await read()).status).toBe(404);
      return saved;
    };
    if (kind === "photo") await privateBlobs.hold("owner", bytes, "image/jpeg");
    else await privateBlobs.blobs.put(bytes, "image/jpeg");
    expect(await store.blobs.get(hash)).not.toBeNull();
  });

  it("leaves no bytes when committing the privacy marker fails", async () => {
    const { store, privateBlobs, read } = setup();
    const update = store.records.update;
    store.records.update = (collection, id, change) => update(collection, id, async (value) => {
      await change(value);
      throw new Error("metadata write failed");
    });
    await expect(privateBlobs.hold("owner", bytes, "image/jpeg")).rejects.toThrow("metadata write failed");
    expect(await store.blobs.get(hash)).toBeNull();
    expect((await read()).status).toBe(404);
  });

  it("leaves only a marker when writing bytes fails", async () => {
    const { store, privateBlobs } = setup();
    vi.spyOn(store.blobs, "put").mockRejectedValueOnce(new Error("disk full"));
    await expect(privateBlobs.hold("owner", bytes, "image/jpeg")).rejects.toThrow("disk full");
    expect(await store.records.read("private-blobs", hash)).toEqual({ owners: [] });
    expect(await store.blobs.get(hash)).toBeNull();
  });
});
