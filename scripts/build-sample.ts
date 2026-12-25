/**
 * Builds the audits that ship with the app: two simulated audits of the same shop, before and after a pretend
 * engine update, and one of the real Clothsy pictures in assets/replay. The real pictures were bought once and are
 * only read again here, so building is free. Usage: npm run build:sample
 */
import { mkdir, readdir, rm, writeFile } from "node:fs/promises";
import path from "node:path";
import { PRODUCTS } from "@/catalog/products";
import { matrix } from "@/core/audit";
import { isDone, type Audit } from "@/core/domain";
import { SAMPLE_PEOPLE } from "@/core/people";
import { fibsFor, PHOTO, seedOf, SIMULATED_ENGINES, type SimulatedEngine } from "@/sample/scenario";
import { createEngine } from "@/server/engine";
import { createPhotoSource } from "@/server/photos";
import { createReplayProvider } from "@/server/providers/replay";
import { createSimulatedProvider } from "@/server/providers/simulated";
import { createReplayPack } from "@/server/replay-pack";
import { createMemoryStore } from "@/server/store/memory-store";

const PICTURES = path.join("public", "sample");
const DATA = path.join("src", "sample", "data");
await mkdir(PICTURES, { recursive: true });
await mkdir(DATA, { recursive: true });
for (const file of await readdir(PICTURES)) if (/^[a-f0-9]{64}\.jpg$/.test(file)) await rm(path.join(PICTURES, file));

const store = createMemoryStore();
const photos = createPhotoSource({ uploads: null });
/** A fixed clock keeps the files the same on every build. */
const START = Date.parse("2026-12-24T14:00:00.000Z");

async function ship(audit: Audit): Promise<Audit> {
  for (const run of audit.runs.filter(isDone)) {
    const blob = await store.blobs.get(run.state.image);
    if (blob) await writeFile(path.join(PICTURES, `${run.state.image}.jpg`), blob.bytes);
  }
  await writeFile(path.join(DATA, `${audit.id}.json`), `${JSON.stringify(audit)}\n`);
  return audit;
}

async function build(engineName: SimulatedEngine, id: string, day: number, baselineId: string | null): Promise<Audit> {
  let tick = 0;
  const engine = createEngine({
    store, photos,
    now: () => new Date(START + day * 86_400_000 + tick++ * 700),
    provider: () => createSimulatedProvider({ plan: (r) => ({ lies: fibsFor(engineName, r.personId, r.garment), harmless: PHOTO, seed: seedOf(r.personId) }) }),
  });
  await engine.create({ id, name: `Halfmoon Supply, ${SIMULATED_ENGINES[engineName].toLowerCase()}`, mode: "simulated", scenario: engineName, productIds: PRODUCTS.map((p) => p.id), personIds: SAMPLE_PEOPLE.map((p) => p.id), control: true, baselineId });
  return ship(await engine.advance(id, 10 * 60_000));
}

/** Dated when the last picture was made. Each reading still says which limits judged it. */
async function buildReal(id: string, name: string): Promise<Audit> {
  const pack = createReplayPack(path.join("assets", "replay"));
  const saved = await pack.summary();
  if (!saved) throw new Error("assets/replay holds no saved Clothsy results. Run save-replay first.");
  const engine = createEngine({ store, photos, now: () => new Date(saved.to), provider: () => createReplayProvider(pack) });
  await engine.create({ id, name, mode: "replay", productIds: saved.productIds, personIds: saved.personIds, repeats: saved.repeats, shirtVersion: saved.shirtVersion, control: false, baselineId: null });
  return ship(await engine.advance(id, 10 * 60_000));
}

const audits = [await build("first", "sample-first", -7, null), await build("update", "sample-update", 0, "sample-first"), await buildReal("clothsy-real", "Real Clothsy check")];
for (const p of SAMPLE_PEOPLE) await writeFile(path.join(PICTURES, `photo-${p.id}.jpg`), (await photos.photo(p.id))!.bytes);

for (const audit of audits) {
  console.log(`\n${audit.id}`);
  for (const c of matrix(audit)) console.log(`${c.personId} ${c.productId.padEnd(20)} ${(c.decision?.verdict ?? "-").padEnd(6)} ${c.decision?.reason ?? ""}`);
}
