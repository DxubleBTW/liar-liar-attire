import { readFile } from "node:fs/promises";
import path from "node:path";
import { beforeAll, describe, expect, it } from "vitest";
import { createDesign } from "@/core/shirt/design";
import { readTestShirt } from "@/core/detector/read-shirt";
import { MANNEQUINS } from "@/sim/people";
import { renderShirtTryOn } from "@/sim/render";
import { fibsFor, photoOf, seedOf } from "@/sample/scenario";
import { createWasmJpeg } from "@/server/images/jpeg-wasm";
import { decodeRaster } from "@/server/images/prepare";
import type { JpegCodec } from "@/server/platform";

const codec = path.join(process.cwd(), "node_modules", "@jsquash", "jpeg", "codec");
const load = async (file: string): Promise<WebAssembly.Module> => WebAssembly.compile(await readFile(path.join(codec, file)));
let jpeg: JpegCodec;
beforeAll(async () => {
  jpeg = createWasmJpeg({ decoder: await load("dec/mozjpeg_dec.wasm"), encoder: await load("enc/mozjpeg_enc.wasm") });
});

const furthest = (a: ArrayLike<number>, b: ArrayLike<number>): number => {
  let most = 0;
  for (let i = 0; i < a.length; i++) most = Math.max(most, Math.abs(a[i]! - b[i]!));
  return most;
};

describe("the JPEG reader and writer for hosts without sharp", () => {
  it("reads a saved photo to the same pixels as sharp", async () => {
    const bytes = new Uint8Array(await readFile("assets/people/p2.jpg"));
    const [ours, sharps] = [await jpeg.decode(bytes), await decodeRaster(bytes)];
    expect([ours.width, ours.height]).toEqual([sharps.width, sharps.height]);
    expect(furthest(ours.data, sharps.data)).toBeLessThanOrEqual(2);
  });

  it("writes a picture that gives the same reading of the test shirt as sharp's", async () => {
    const person = MANNEQUINS[0]!;
    const garment = { kind: "test-shirt", id: "blocks" } as const;
    const { image } = renderShirtTryOn(person, createDesign("blocks"), { lies: fibsFor("first", person.id, garment), harmless: photoOf(person.id), seed: seedOf(person.id) });
    const read = readTestShirt(await jpeg.decode(await jpeg.encode(image, 82)), createDesign("blocks"), null);
    const sharp = (await import("sharp")).default;
    const theirs = await sharp(image.data, { raw: { width: image.width, height: image.height, channels: 4 } }).removeAlpha().jpeg({ quality: 82 }).toBuffer();
    const expected = readTestShirt(await decodeRaster(theirs), createDesign("blocks"), null);
    expect(read.findings.map((f) => [f.check, f.severity])).toEqual(expected.findings.map((f) => [f.check, f.severity]));
  });

  it("refuses a damaged file instead of giving back noise", async () => {
    await expect(jpeg.decode(new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 1, 2, 3]))).rejects.toThrow();
  });
});
