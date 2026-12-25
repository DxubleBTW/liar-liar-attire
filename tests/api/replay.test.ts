/**
 * Replay audits from the web: the pack summary, and creating and running a replay audit through the routes.
 * The pack is a temporary folder of small real JPEGs, indexed under the same request keys the engine builds,
 * so a finished run proves the saved result was really found.
 */
import { mkdtemp, rm, unlink, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import sharp from "sharp";
import { afterEach, describe, expect, it, vi } from "vitest";
import { isDone, type Audit, type GarmentRef } from "@/core/domain";
import { createApp, type App } from "@/server/app";
import { garmentInput, titleOf } from "@/server/garments";
import { createPhotoSource } from "@/server/photos";
import { requestKey } from "@/server/providers/request-key";
import { REPLAY_INDEX_FILE, replayFileName, type ReplayPackEntry } from "@/server/replay-pack";
import { advanceAudit, createAudit } from "@/server/routes/audits";
import { createMemoryStore, sha256Hex } from "@/server/store/memory-store";
import { ApiErrorSchema, AuditReplySchema } from "@/shared/api";

const HOST = "localhost:3000";
const NOT_HERE = "Those saved results are not in this installation.";

interface Saved {
  personId: string;
  garment: GarmentRef;
  repeat: number;
  capturedAt: string;
}

const shirt: GarmentRef = { kind: "test-shirt", id: "blocks" };
const product = (id: string): GarmentRef => ({ kind: "product", id });

/** Two people and two products, two tries each, listed out of catalog and people order on purpose. */
const FULL: readonly Saved[] = [
  { personId: "p1", garment: shirt, repeat: 1, capturedAt: "2026-12-21T15:30:00.000Z" },
  { personId: "p2", garment: shirt, repeat: 1, capturedAt: "2026-12-20T09:00:00.000Z" },
  ...["p1", "p2"].flatMap((personId) =>
    ["orchard-check-top", "halfmoon-logo-tee"].flatMap((id) => [1, 2].map((repeat) => ({ personId, garment: product(id), repeat, capturedAt: "2026-12-20T10:00:00.000Z" }))),
  ),
  // Person C has a product but no test shirt, so neither counts, and its earlier date is not part of the range.
  { personId: "p3", garment: product("fern-print-top"), repeat: 1, capturedAt: "2026-12-19T08:00:00.000Z" },
];

const photos = createPhotoSource({ uploads: null });
const folders: string[] = [];

afterEach(async () => {
  vi.restoreAllMocks();
  for (const folder of folders.splice(0)) await rm(folder, { recursive: true, force: true });
});

async function jpeg(shade: number): Promise<Uint8Array> {
  return new Uint8Array(await sharp({ create: { width: 96, height: 144, channels: 3, background: { r: 200, g: shade, b: 170 } } }).jpeg().toBuffer());
}

/** The key the engine builds for this try-on, from the same photo and garment picture it would send. */
async function keyOf(saved: Saved): Promise<string> {
  const person = await photos.photo(saved.personId);
  if (!person) throw new Error(`No photo for ${saved.personId}`);
  const garmentImage = await garmentInput(saved.garment);
  return requestKey({ personId: saved.personId, garment: saved.garment, repeat: saved.repeat, person, garmentImage, title: titleOf(saved.garment), purpose: "demo" });
}

async function tempFolder(): Promise<string> {
  const folder = await mkdtemp(path.join(os.tmpdir(), "lla-replay-"));
  folders.push(folder);
  return folder;
}

async function writePack(saved: readonly Saved[]): Promise<{ folder: string; entries: ReplayPackEntry[] }> {
  const folder = await tempFolder();
  const entries: ReplayPackEntry[] = [];
  for (const [i, s] of saved.entries()) {
    // A different shade per entry, so every entry has its own file.
    const bytes = await jpeg(30 + i * 9);
    const file = replayFileName(sha256Hex(bytes), "image/jpeg");
    await writeFile(path.join(folder, file), bytes);
    entries.push({ requestKey: await keyOf(s), tryOnId: `tryon_saved_${i + 1}`, capturedAt: s.capturedAt, latencyMs: 7_000 + i, mime: "image/jpeg", file, garment: s.garment, personId: s.personId, repeat: s.repeat, shirtVersion: "2" });
  }
  await writeFile(path.join(folder, REPLAY_INDEX_FILE), JSON.stringify({ version: 1, entries }));
  return { folder, entries };
}

const appWith = (replayFolder: string): App => createApp({ store: createMemoryStore(), env: {}, replayFolder });

function request(url: string, init: { method?: string; body?: BodyInit; headers?: Record<string, string> } = {}): Request {
  const { headers = {}, ...rest } = init;
  return new Request(`http://${HOST}${url}`, { ...rest, headers: { host: HOST, ...headers } });
}
const post = (url: string, body: unknown): Request => request(url, { method: "POST", body: JSON.stringify(body), headers: { "content-type": "application/json" } });

const REPLAY_AUDIT = {
  name: "Saved results",
  mode: "replay",
  productIds: ["halfmoon-logo-tee", "orchard-check-top"],
  personIds: ["p2", "p1"],
  repeats: 2,
  control: false,
} as const;

async function runToEnd(app: App, id: string): Promise<Audit> {
  for (let i = 0; i < 10; i++) {
    const res = await advanceAudit(app)(request(`/api/audits/${id}/advance`, { method: "POST" }), Promise.resolve({ id }));
    expect(res.status).toBe(200);
    const audit = AuditReplySchema.parse(await res.json()).audit;
    if (!audit.runs.some((r) => r.state.status === "queued" || r.state.status === "running")) return audit;
  }
  throw new Error(`Audit ${id} did not finish.`);
}

describe("the replay summary", () => {
  it("lists what a full pack holds, in catalog and people order", async () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => undefined);
    const { folder } = await writePack(FULL);
    expect(await appWith(folder).replay.summary()).toEqual({
      productIds: ["halfmoon-logo-tee", "orchard-check-top"],
      personIds: ["p1", "p2"],
      shirtVersion: "2",
      repeats: 2,
      from: "2026-12-20T09:00:00.000Z",
      to: "2026-12-21T15:30:00.000Z",
    });
    expect(warn).not.toHaveBeenCalled();
  });

  it("leaves out a person whose test shirt file is missing", async () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => undefined);
    const { folder, entries } = await writePack(FULL);
    const p1Shirt = entries.find((e) => e.personId === "p1" && e.garment.kind === "test-shirt")!;
    await unlink(path.join(folder, p1Shirt.file));
    expect(await appWith(folder).replay.summary()).toEqual({
      productIds: ["halfmoon-logo-tee", "orchard-check-top"],
      personIds: ["p2"],
      shirtVersion: "2",
      repeats: 2,
      from: "2026-12-20T09:00:00.000Z",
      to: "2026-12-20T10:00:00.000Z",
    });
    expect(warn).toHaveBeenCalledTimes(1);
    expect(String(warn.mock.calls[0]?.[0])).toContain(p1Shirt.file);
  });

  it("is null with one warning when the index is broken", async () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => undefined);
    const folder = await tempFolder();
    await writeFile(path.join(folder, REPLAY_INDEX_FILE), "{ not json");
    const app = appWith(folder);
    expect(await app.replay.summary()).toBeNull();
    expect(await app.replay.summary()).toBeNull();
    expect(warn).toHaveBeenCalledTimes(1);
  });

  it("is null when there is no folder", async () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => undefined);
    const folder = await tempFolder();
    expect(await appWith(path.join(folder, "not-here")).replay.summary()).toBeNull();
    expect(warn).not.toHaveBeenCalled();
  });

  it("is null when the pack holds test shirts only, because there is no product to check", async () => {
    const { folder } = await writePack(FULL.filter((s) => s.garment.kind === "test-shirt"));
    expect(await appWith(folder).replay.summary()).toBeNull();
  });
});

describe("replay audits", () => {
  it("run to the end from the saved results with no network call, keeping each try-on's id, time and latency", async () => {
    const fetchSpy = vi.spyOn(globalThis, "fetch");
    const { folder, entries } = await writePack(FULL);
    const app = appWith(folder);
    const res = await createAudit(app)(post("/api/audits", REPLAY_AUDIT));
    expect(res.status).toBe(201);
    const created = AuditReplySchema.parse(await res.json()).audit;
    expect(created.mode).toBe("replay");
    expect(created.scenario).toBeUndefined();
    // Two test shirts and two products twice on two people. No plain control shirt.
    expect(created.runs).toHaveLength(10);
    expect(created.runs.some((r) => r.garment.kind === "control")).toBe(false);

    const done = await runToEnd(app, created.id);
    expect(done.runs.every(isDone)).toBe(true);
    for (const run of done.runs.filter(isDone)) {
      const saved = entries.find((e) => e.personId === run.personId && e.garment.kind === run.garment.kind && e.garment.id === run.garment.id && e.repeat === run.repeat);
      expect(saved, run.id).toBeDefined();
      expect(run.state.source).toEqual({ mode: "replay", tryOnId: saved!.tryOnId, capturedAt: saved!.capturedAt });
      expect(run.state.latencyMs).toBe(saved!.latencyMs);
      expect(run.state.image).toBe(saved!.file.slice(0, 64));
    }
    expect(fetchSpy).not.toHaveBeenCalled();
  });

  it.each([
    ["a product the pack does not hold", { ...REPLAY_AUDIT, productIds: ["fern-print-top"] }, NOT_HERE],
    ["a person the pack does not hold", { ...REPLAY_AUDIT, personIds: ["m3"] }, NOT_HERE],
    ["a person with products but no test shirt", { ...REPLAY_AUDIT, personIds: ["m2"], productIds: ["fern-print-top"] }, NOT_HERE],
    ["a person twice", { ...REPLAY_AUDIT, personIds: ["m1", "m1"] }, null],
    ["more tries than were saved", { ...REPLAY_AUDIT, repeats: 3 }, null],
    ["the plain control shirt", { ...REPLAY_AUDIT, control: true }, null],
    ["a scenario", { ...REPLAY_AUDIT, scenario: "first" }, null],
  ])("refuses %s with 400", async (_what, body, message) => {
    const { folder } = await writePack(FULL);
    const app = appWith(folder);
    const res = await createAudit(app)(post("/api/audits", body));
    expect(res.status).toBe(400);
    const error = ApiErrorSchema.parse(await res.json()).error;
    expect(error.code).toBe("bad-request");
    if (message) expect(error.message).toBe(message);
    expect(await app.store.records.list("audits")).toEqual([]);
  });

  it("are refused when there is no pack", async () => {
    const app = appWith(path.join(await tempFolder(), "not-here"));
    const res = await createAudit(app)(post("/api/audits", REPLAY_AUDIT));
    expect(res.status).toBe(400);
    expect(ApiErrorSchema.parse(await res.json()).error.message).toBe(NOT_HERE);
  });

  it("do not open the door to live audits or to fictional people in simulated ones", async () => {
    const { folder } = await writePack(FULL);
    const app = appWith(folder);
    const live = await createAudit(app)(post("/api/audits", { ...REPLAY_AUDIT, mode: "live" }));
    expect(live.status).toBe(400);
    const simulated = await createAudit(app)(post("/api/audits", { name: "Pretend", mode: "simulated", scenario: "first", productIds: ["halfmoon-logo-tee"], personIds: ["p1"] }));
    expect(simulated.status).toBe(400);
    expect(ApiErrorSchema.parse(await simulated.json()).error.message).toBe("A simulated check can use the people in the sample set only, each one once.");
    expect(await app.store.records.list("audits")).toEqual([]);
  });
});
