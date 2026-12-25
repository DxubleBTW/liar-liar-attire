import { createHash } from "node:crypto";
import { mkdtemp, readdir, readFile, rm, stat, utimes, writeFile, mkdir } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import type { ContentHash } from "@/core/domain";
import { createFileStore } from "@/server/store/file-store";
import { createMemoryStore, type Store } from "@/server/store/memory-store";
import { createSqlStore } from "@/server/store/sql-store";
import { sqlDatabase } from "../support/sql-database";

const sha256 = (bytes: Uint8Array): string => createHash("sha256").update(bytes).digest("hex");
const png = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 1, 2, 3, 4]);
const jpg = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 9, 8, 7, 6]);

let root = "";
beforeEach(async () => {
  root = await mkdtemp(path.join(tmpdir(), "lla-store-"));
});
afterEach(async () => {
  await rm(root, { recursive: true, force: true, maxRetries: 5, retryDelay: 50 });
});

const kinds: Array<[string, () => Store]> = [
  ["memory store", () => createMemoryStore()],
  ["file store", () => createFileStore(root)],
  ["SQL store", () => createSqlStore(sqlDatabase())],
];

describe.each(kinds)("%s", (_name, make) => {
  describe("blobs", () => {
    it("names a blob by the SHA-256 of its bytes and gives the same bytes back", async () => {
      const { blobs } = make();
      const hash = await blobs.put(png, "image/png");
      expect(hash).toBe(sha256(png));
      const got = await blobs.get(hash);
      expect(got?.mime).toBe("image/png");
      expect(Array.from(got?.bytes ?? [])).toEqual(Array.from(png));
    });

    it("returns the same hash when the same bytes are stored twice", async () => {
      const { blobs } = make();
      const first = await blobs.put(jpg, "image/jpeg");
      const second = await blobs.put(jpg, "image/jpeg");
      expect(second).toBe(first);
    });

    it("returns null for a blob that was never stored or has been deleted", async () => {
      const { blobs } = make();
      expect(await blobs.get(sha256(new Uint8Array([42])))).toBeNull();
      const hash = await blobs.put(jpg, "image/jpeg");
      await blobs.delete(hash);
      expect(await blobs.get(hash)).toBeNull();
      await expect(blobs.delete(hash)).resolves.toBeUndefined();
    });

    it("refuses a hash that is not 64 lowercase hex characters", async () => {
      const { blobs } = make();
      await expect(blobs.get("../../etc/passwd")).rejects.toThrow(/hash/i);
    });
  });

  describe("records", () => {
    it("returns null for a record that does not exist", async () => {
      const { records } = make();
      expect(await records.read("audits", "nope")).toBeNull();
    });

    it("reads back what was written", async () => {
      const { records } = make();
      await records.write("audits", "a1", { name: "First", n: 3 });
      expect(await records.read("audits", "a1")).toEqual({ name: "First", n: 3 });
    });

    it("lists the ids in a collection and an empty list for an unknown collection", async () => {
      const { records } = make();
      await records.write("audits", "b", 1);
      await records.write("audits", "a", 2);
      await records.write("other", "c", 3);
      expect((await records.list("audits")).sort()).toEqual(["a", "b"]);
      expect(await records.list("empty")).toEqual([]);
    });

    it("deletes a record, and deleting a missing record is fine", async () => {
      const { records } = make();
      await records.write("audits", "a", 1);
      await records.delete("audits", "a");
      expect(await records.read("audits", "a")).toBeNull();
      await expect(records.delete("audits", "a")).resolves.toBeUndefined();
    });

    it.each(["../x", "A", "", "a/b", "a\\b", ".hidden", "-dash", "a.json", "x".repeat(129)])(
      "refuses the unsafe name %j as a collection or an id",
      async (bad) => {
        const { records } = make();
        await expect(records.read(bad, "ok")).rejects.toThrow(/name/i);
        await expect(records.write("ok", bad, 1)).rejects.toThrow(/name/i);
        await expect(records.update("ok", bad, () => 1)).rejects.toThrow(/name/i);
        await expect(records.list(bad)).rejects.toThrow(/name/i);
        await expect(records.delete("ok", bad)).rejects.toThrow(/name/i);
      },
    );

    it("accepts names of 1 and 128 allowed characters", async () => {
      const { records } = make();
      await records.write("a", "x".repeat(128), 1);
      expect(await records.read("a", "x".repeat(128))).toBe(1);
    });

    it("update gives null for a new record, then the saved value, and returns the new value", async () => {
      const { records } = make();
      const seen: unknown[] = [];
      const first = await records.update("c", "r", (current) => {
        seen.push(current);
        return { n: 1 };
      });
      const second = await records.update("c", "r", (current) => {
        seen.push(current);
        return { n: 2 };
      });
      expect(seen).toEqual([null, { n: 1 }]);
      expect(first).toEqual({ n: 1 });
      expect(second).toEqual({ n: 2 });
      expect(await records.read("c", "r")).toEqual({ n: 2 });
    });

    it("a failing change leaves the record as it was and the next update still runs", async () => {
      const { records } = make();
      await records.write("c", "r", { n: 1 });
      await expect(
        records.update("c", "r", () => {
          throw new Error("boom");
        }),
      ).rejects.toThrow("boom");
      expect(await records.read("c", "r")).toEqual({ n: 1 });
      await records.update("c", "r", () => ({ n: 2 }));
      expect(await records.read("c", "r")).toEqual({ n: 2 });
    });

    it("50 parallel updates of one record lose no change", async () => {
      const { records } = make();
      await Promise.all(
        Array.from({ length: 50 }, () =>
          records.update("c", "counter", async (current) => {
            const n = typeof current === "number" ? current : 0;
            await new Promise((resolve) => setTimeout(resolve, 1));
            return n + 1;
          }),
        ),
      );
      expect(await records.read("c", "counter")).toBe(50);
    });

    it("keeps a stored value separate from the caller's object", async () => {
      const { records } = make();
      const value = { list: [1] };
      await records.write("c", "r", value);
      value.list.push(2);
      expect(await records.read("c", "r")).toEqual({ list: [1] });
    });
  });
});

describe("file store on disk", () => {
  it("writes blob bytes unchanged to blobs/<sha256>.png or .jpg", async () => {
    const { blobs } = createFileStore(root);
    const pngHash = await blobs.put(png, "image/png");
    const jpgHash = await blobs.put(jpg, "image/jpeg");
    expect(Array.from(await readFile(path.join(root, "blobs", `${pngHash}.png`)))).toEqual(Array.from(png));
    expect(Array.from(await readFile(path.join(root, "blobs", `${jpgHash}.jpg`)))).toEqual(Array.from(jpg));
  });

  it("does not rewrite a blob file that already holds the same bytes", async () => {
    const { blobs } = createFileStore(root);
    const hash = await blobs.put(png, "image/png");
    const file = path.join(root, "blobs", `${hash}.png`);
    const old = new Date(Date.now() - 60_000);
    await utimes(file, old, old);
    await blobs.put(png, "image/png");
    expect(Math.abs((await stat(file)).mtimeMs - old.getTime())).toBeLessThan(1000);
  });

  it("returns null for a blob whose file no longer matches its name", async () => {
    const { blobs } = createFileStore(root);
    const hash: ContentHash = await blobs.put(png, "image/png");
    await writeFile(path.join(root, "blobs", `${hash}.png`), new Uint8Array([1, 2, 3]));
    expect(await blobs.get(hash)).toBeNull();
  });

  it("stores a record at records/<collection>/<id>.json and leaves no temp files", async () => {
    const { records } = createFileStore(root);
    await records.write("audits", "a1", { ok: true });
    await records.update("audits", "a1", () => ({ ok: false }));
    const dir = path.join(root, "records", "audits");
    expect(await readdir(dir)).toEqual(["a1.json"]);
    expect(JSON.parse(await readFile(path.join(dir, "a1.json"), "utf8"))).toEqual({ ok: false });
  });

  it("throws a clear error for a corrupt record instead of treating it as missing", async () => {
    const { records } = createFileStore(root);
    const dir = path.join(root, "records", "ledger");
    await mkdir(dir, { recursive: true });
    await writeFile(path.join(dir, "credits.json"), "{ not json");
    await expect(records.read("ledger", "credits")).rejects.toThrow(/corrupt/i);
    await expect(records.update("ledger", "credits", () => ({ fresh: true }))).rejects.toThrow(/corrupt/i);
    expect(await readFile(path.join(dir, "credits.json"), "utf8")).toBe("{ not json");
  });

  it("removes a lock file older than 30 seconds and carries on", async () => {
    const { records } = createFileStore(root);
    const dir = path.join(root, "records", "c");
    await mkdir(dir, { recursive: true });
    const lock = path.join(dir, "r.lock");
    await writeFile(lock, "crashed");
    const old = new Date(Date.now() - 31_000);
    await utimes(lock, old, old);
    await expect(records.update("c", "r", () => 7)).resolves.toBe(7);
    expect(await readdir(dir)).toEqual(["r.json"]);
  });

  it("waits while another process holds the lock, then runs", async () => {
    const { records } = createFileStore(root);
    const dir = path.join(root, "records", "c");
    await mkdir(dir, { recursive: true });
    const lock = path.join(dir, "r.lock");
    await writeFile(lock, "other process");
    let ran = false;
    const pending = records.update("c", "r", () => {
      ran = true;
      return 1;
    });
    await new Promise((resolve) => setTimeout(resolve, 300));
    expect(ran).toBe(false);
    await rm(lock);
    await expect(pending).resolves.toBe(1);
  });

  it("gives up with an error after about 10 seconds when the lock is never released", async () => {
    const { records } = createFileStore(root);
    const dir = path.join(root, "records", "c");
    await mkdir(dir, { recursive: true });
    await writeFile(path.join(dir, "r.lock"), "other process");
    const started = Date.now();
    await expect(records.update("c", "r", () => 1)).rejects.toThrow(/lock/i);
    const waited = Date.now() - started;
    expect(waited).toBeGreaterThanOrEqual(9_500);
    expect(waited).toBeLessThan(15_000);
    expect(await records.read("c", "r")).toBeNull();
  }, 20_000);

  it("getStore returns one shared file store kept in DATA_DIR", async () => {
    const before = process.env.DATA_DIR;
    process.env.DATA_DIR = root;
    try {
      const { getStore } = await import("@/server/store");
      const store = getStore();
      expect(getStore()).toBe(store);
      await store.records.write("c", "r", 1);
      expect(await readdir(path.join(root, "records", "c"))).toEqual(["r.json"]);
    } finally {
      if (before === undefined) delete process.env.DATA_DIR;
      else process.env.DATA_DIR = before;
    }
  });

  it("two store objects on the same folder lose no change when updating in parallel", async () => {
    const a = createFileStore(root);
    const b = createFileStore(root);
    await Promise.all(
      Array.from({ length: 30 }, (_, i) =>
        (i % 2 === 0 ? a : b).records.update("c", "counter", (current) =>
          typeof current === "number" ? current + 1 : 1,
        ),
      ),
    );
    expect(await a.records.read("c", "counter")).toBe(30);
  });
});

describe("the SQL store of the public site", () => {
  const HOUR = 3_600_000;

  it("still has everything when the app starts again on the same database", async () => {
    const db = sqlDatabase();
    const before = createSqlStore(db);
    await before.records.write("audits", "one", { n: 1 });
    const hash = await before.blobs.put(png, "image/png");
    const after = createSqlStore(db);
    expect(await after.records.read("audits", "one")).toEqual({ n: 1 });
    expect(Array.from((await after.blobs.get(hash))?.bytes ?? [])).toEqual(Array.from(png));
  });

  it("forgets a check a week after it was made, however often it changed, and removes it from the database", async () => {
    const db = sqlDatabase();
    let time = 0;
    const store = createSqlStore(db, { now: () => time });
    expect(store.keepsForHours).toBe(168);
    await store.records.write("audits", "one", { n: 1 });
    time = 100 * HOUR;
    await store.records.update("audits", "one", () => ({ n: 2 }));
    time = 168 * HOUR;
    expect(await store.records.read("audits", "one")).toEqual({ n: 2 });
    time += 1;
    expect(await store.records.read("audits", "one")).toBeNull();
    expect(await store.records.list("audits")).toEqual([]);
    await store.records.write("audits", "two", { n: 3 });
    expect(db.exec("SELECT id FROM records").toArray()).toEqual([{ id: "two" }]);
  });

  it("keeps a picture as long as the newest check that needed it", async () => {
    let time = 0;
    const store = createSqlStore(sqlDatabase(), { now: () => time });
    const hash = await store.blobs.put(png, "image/png");
    time = 160 * HOUR;
    await store.blobs.put(png, "image/png");
    time = 300 * HOUR;
    expect(await store.blobs.get(hash)).not.toBeNull();
    time = 329 * HOUR;
    expect(await store.blobs.get(hash)).toBeNull();
  });

  it("drops the oldest checks with their pictures when room runs out, and never half of one", async () => {
    let time = 0;
    const store = createSqlStore(sqlDatabase(), { now: () => time, maxPictureBytes: 30 });
    const picture = (n: number): Uint8Array => new Uint8Array([...png, n]);
    const hashes: string[] = [];
    for (const n of [1, 2, 3]) {
      time = n * 2 * HOUR;
      await store.records.write("audits", `check${n}`, { n });
      time += 1000;
      hashes.push(await store.blobs.put(picture(n), "image/png"));
    }
    expect(await store.records.list("audits")).toEqual(["check2", "check3"]);
    expect(await store.blobs.get(hashes[0]!)).toBeNull();
    expect(await store.blobs.get(hashes[1]!)).not.toBeNull();
    expect(await store.blobs.get(hashes[2]!)).not.toBeNull();
  });

  const paidFor = (hash: string): unknown => ({ schema: 1, entries: [{ key: "a", state: "spent", result: { image: hash } }] });

  it("never forgets the credit ledger, the daily counts or a paid picture", async () => {
    const db = sqlDatabase();
    let time = 0;
    const store = createSqlStore(db, { now: () => time });
    const paid = await store.blobs.put(png, "image/png");
    const other = await store.blobs.put(new Uint8Array([...png, 9]), "image/png");
    await store.records.write("ledger", "credits", paidFor(paid));
    await store.records.write("daily-caps", "judge-credits", { day: "2026-12-25", used: 2 });
    time = 2000 * HOUR;
    await store.records.write("audits", "new", { n: 1 });
    expect(await store.records.read("ledger", "credits")).toEqual(paidFor(paid));
    expect(await store.records.list("ledger")).toEqual(["credits"]);
    expect(await store.records.read("daily-caps", "judge-credits")).toEqual({ day: "2026-12-25", used: 2 });
    expect(await store.blobs.get(paid)).not.toBeNull();
    expect(await store.blobs.get(other)).toBeNull();
    expect(db.exec("SELECT hash FROM pictures").toArray()).toEqual([{ hash: paid }]);
  });

  it("does not hang when paid pictures alone take more room than there is", async () => {
    let time = 0;
    const store = createSqlStore(sqlDatabase(), { now: () => time, maxPictureBytes: 10 });
    // One write, so the ledger names the picture before the store looks for room.
    const hash = createHash("sha256").update(png).digest("hex");
    await store.records.write("ledger", "credits", paidFor(hash));
    await store.blobs.put(png, "image/png");
    time = 2 * HOUR;
    await store.blobs.put(new Uint8Array([...png, 1]), "image/png");
    expect(await store.blobs.get(hash as ContentHash)).not.toBeNull();
  });
});
