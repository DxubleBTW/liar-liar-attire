/**
 * Makes the pictures of the test shirts we send to a try-on engine: each design printed on a photo of a blank T-shirt.
 * A new picture has a new hash, so every try-on bought with the old one would be bought again. Only run this on purpose.
 * The product pictures beside them are not made here any more. They stay as they were sent, because they are paid for.
 * Usage: npm run build:garments
 */
import { readFile } from "node:fs/promises";
import path from "node:path";
import sharp from "sharp";
import { createDesign, type DesignId } from "@/core/shirt/design";
import { STEADY } from "@/sim/changes";
import { readPlate } from "@/sim/plate";
import { wearShirt } from "@/sim/wear";

const BACKGROUND = "#eceef0";
const plate = await readPlate(new Uint8Array(await readFile(path.join("assets", "plates", "tee-flat.plate"))));
const { width, height } = plate;

for (const id of ["blocks", "grid", "stripes", "plain"] satisfies DesignId[]) {
  const { data } = wearShirt({ plate, behind: null }, createDesign(id), { harmless: STEADY, detail: 1 }).image;
  const raw = { width, height, channels: 4 } as const;
  const shirt = await sharp(data, { raw }).png().toBuffer();
  const outline = await sharp(data, { raw }).extractChannel(3).linear(0.24).blur(12).raw().toBuffer();
  const shadow = await sharp({ create: { width, height, channels: 3, background: "#1b1f26" } }).joinChannel(outline, { raw: { width, height, channels: 1 } }).png().toBuffer();
  const file = path.join("assets", "garments", `test-shirt-${id}.png`);
  await sharp({ create: { width, height, channels: 3, background: BACKGROUND } }).composite([{ input: shadow, top: 8, left: 0 }, { input: shirt }]).removeAlpha().png().toFile(file);
  console.log(`Wrote ${file}`);
}
