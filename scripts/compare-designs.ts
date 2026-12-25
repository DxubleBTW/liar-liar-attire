/**
 * Which test-shirt design still tells us something when a picture gets soft? Honest simulated pictures only, no fibs.
 * It picks the design for the first paid test. Real results may rank them differently.
 * Usage: npx tsx scripts/compare-designs.ts
 */
import { writeFile } from "node:fs/promises";
import path from "node:path";
import sharp from "sharp";
import { readTestShirt } from "@/core/detector/read-shirt";
import { compareDesigns, type DesignSample } from "@/core/shirt/compare";
import { createDesign, type DesignId } from "@/core/shirt/design";
import { SAMPLE_PEOPLE } from "@/core/people";
import { PHOTO, seedOf } from "@/sample/scenario";
import { decodeRaster } from "@/server/images/prepare";
import { createPhotoSource } from "@/server/photos";
import { sceneOf } from "@/server/scenes";
import { wearShirt } from "@/sim/wear";

const DESIGNS: readonly DesignId[] = ["blocks", "grid", "stripes"];
/** Blur radius in pixels on pictures 640 wide. */
const LEVELS = [{ blur: 0.6, name: "Sharp" }, { blur: 1.8, name: "A little soft" }, { blur: 3, name: "Soft" }, { blur: 4.5, name: "Very soft" }];
/** The page shows this person at every level. */
const SHOWN = "m2";

const photos = createPhotoSource({ uploads: null });
const people = await Promise.all(SAMPLE_PEOPLE.map(async ({ id }) => ({ id, scene: (await sceneOf(id))!, photo: await decodeRaster((await photos.photo(id))!.bytes) })));

const levels = [];
for (const [step, { blur, name }] of LEVELS.entries()) {
  const samples: DesignSample[] = [];
  for (const designId of DESIGNS) {
    for (const m of people) {
      const { image } = wearShirt(m.scene, createDesign(designId), { harmless: { ...PHOTO, blur }, seed: seedOf(m.id) });
      samples.push({ designId, personId: m.id, reading: readTestShirt(image, createDesign(designId), m.photo) });
      if (m.id === SHOWN) {
        await sharp(Buffer.from(image.data), { raw: { width: image.width, height: image.height, channels: 4 } }).removeAlpha().jpeg({ quality: 82 }).toFile(path.join("public", "sample", `design-${designId}-${step + 1}.jpg`));
      }
    }
  }
  const result = compareDesigns(samples);
  const falseAlarms = Object.fromEntries(DESIGNS.map((d) => [d, samples.filter((s) => s.designId === d && s.reading.findings.some((f) => f.outcome === "changed")).length]));
  levels.push({ name, blur, best: result.best, because: result.because, scores: result.ranking.map((r) => ({ ...r, falseAlarms: falseAlarms[r.designId] ?? 0 })) });
  console.log(`${name}: ${result.because}`, JSON.stringify(falseAlarms));
}
await writeFile(path.join("src", "sample", "data", "designs.json"), `${JSON.stringify({ people: people.length, levels }, null, 1)}\n`);
