/**
 * Makes the pictures that the pages share: the test shirt with nothing printed on it, where its squares go, and a small
 * copy of every garment that a try-on engine is sent. Usage: npm run build:pictures
 */
import { mkdir, readdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import sharp from "sharp";
import { createDesign } from "@/core/shirt/design";
import { STEADY } from "@/sim/changes";
import { readPlate } from "@/sim/plate";
import { wearShirt } from "@/sim/wear";
import { flatUrl } from "@/ui/pictures";

/** The pages print the squares themselves, so they can move. */
async function blankShirt(): Promise<void> {
  const plate = await readPlate(new Uint8Array(await readFile(path.join("assets", "plates", "tee-flat.plate"))));
  const { image } = wearShirt({ plate, behind: null }, createDesign("plain"), { harmless: STEADY, detail: 1 });
  await sharp(Buffer.from(image.data), { raw: { width: image.width, height: image.height, channels: 4 } }).webp({ quality: 88, alphaQuality: 90 }).toFile(path.join("public", "home", "blank-tee.webp"));

  const design = createDesign("blocks");
  const at = wearShirt({ plate, behind: null }, design, { harmless: STEADY, detail: 1 }).marks.map((m) => m.at!);
  const side = ((at[3]!.x - at[0]!.x) / 3 / design.pitchX) * design.marks[0]!.rect.w;
  const share = (v: number): number => Math.round((v / image.width) * 1e4) / 1e4;
  await writeFile(path.join("src", "ui", "shirt-squares.json"), `${JSON.stringify({ side: share(side), centers: at.map((p) => [share(p.x), share(p.y)]) })}\n`);
}

/** The first shirt is still on the saved Clothsy pictures, so it gets a small copy too. */
const flats = async () => (await readdir(path.join("assets", "garments"))).filter((file) => file.endsWith(".png")).map((file) =>
  sharp(path.join("assets", "garments", file)).resize(640, 640, { fit: "contain", background: "#eceef0" }).webp({ quality: 84 }).toFile(path.join("public", flatUrl(path.parse(file).name))));

await mkdir(path.join("public", "products", "flat"), { recursive: true });
await mkdir(path.join("public", "home"), { recursive: true });
await Promise.all([blankShirt(), ...(await flats())]);
