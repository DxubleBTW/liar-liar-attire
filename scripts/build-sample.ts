/**
 * Builds the sample audit that ships with the app: two simulated audits of the same shop, before and after a
 * pretend engine update. Usage: npx tsx scripts/build-sample.ts
 */
import { mkdir, readdir, rm, writeFile } from "node:fs/promises";
import path from "node:path";
import { PRODUCTS } from "@/catalog/products";
import { matrix } from "@/core/audit";
import { isDone, type Audit } from "@/core/domain";
import { DRAWN_PEOPLE } from "@/core/people";
import { fibsFor, photoOf, seedOf, SIMULATED_ENGINES, type SimulatedEngine } from "@/sample/scenario";
import { createEngine } from "@/server/engine";
import { createPhotoSource } from "@/server/photos";
import { createSimulatedProvider } from "@/server/providers/simulated";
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

async function build(engineName: SimulatedEngine, id: string, day: number, baselineId: string | null): Promise<Audit> {
  let tick = 0;
  const engine = createEngine({
    store, photos,
    now: () => new Date(START + day * 86_400_000 + tick++ * 700),
    provider: () => createSimulatedProvider({ plan: (r) => ({ lies: fibsFor(engineName, r.personId, r.garment), harmless: photoOf(r.personId), seed: seedOf(r.personId) }) }),
  });
  await engine.create({ id, name: `Halfmoon Supply, ${SIMULATED_ENGINES[engineName].toLowerCase()}`, mode: "simulated", scenario: engineName, productIds: PRODUCTS.map((p) => p.id), personIds: DRAWN_PEOPLE.map((p) => p.id), control: true, baselineId });
  const audit = await engine.advance(id, 10 * 60_000);
  for (const run of audit.runs.filter(isDone)) {
    const blob = await store.blobs.get(run.state.image);
    if (blob) await writeFile(path.join(PICTURES, `${run.state.image}.jpg`), blob.bytes);
  }
  await writeFile(path.join(DATA, `${id}.json`), `${JSON.stringify(audit)}\n`);
  return audit;
}

const audits = [await build("first", "sample-first", -7, null), await build("update", "sample-update", 0, "sample-first")];
for (const p of DRAWN_PEOPLE) await writeFile(path.join(PICTURES, `photo-${p.id}.jpg`), (await photos.photo(p.id))!.bytes);

for (const audit of audits) {
  console.log(`\n${audit.id}`);
  for (const c of matrix(audit)) console.log(`${c.personId} ${c.productId.padEnd(20)} ${(c.decision?.verdict ?? "-").padEnd(6)} ${c.decision?.reason ?? ""}`);
}
