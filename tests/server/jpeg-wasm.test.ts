import { readFile } from "node:fs/promises";
import path from "node:path";
import { afterEach, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { createDesign } from "@/core/shirt/design";
import { readTestShirt } from "@/core/detector/read-shirt";
import { fibsFor, PHOTO, seedOf } from "@/sample/scenario";
import { createWasmJpeg } from "@/server/images/jpeg-wasm";
import { decodeRaster, inspectResult } from "@/server/images/prepare";
import type { JpegCodec, Platform } from "@/server/platform";
import { sceneOf } from "@/server/scenes";
import { wearShirt } from "@/sim/wear";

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
    const garment = { kind: "test-shirt", id: "blocks" } as const;
    const { image } = wearShirt((await sceneOf("m4"))!, createDesign("blocks"), { lies: fibsFor("update", "m4", garment), harmless: PHOTO, seed: seedOf("m4") });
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

describe("checking a finished try-on without sharp", () => {
  beforeEach(() => {
    globalThis.liarLiarPlatform = { jpeg } as Platform;
  });
  afterEach(() => {
    globalThis.liarLiarPlatform = undefined;
  });
  const real = async (): Promise<Uint8Array> => new Uint8Array(await readFile("tests/fixtures/clothsy-shirt-2-p1.jpg"));
  const plain = async (width: number, height: number, format: "jpeg" | "png"): Promise<Uint8Array> => {
    const sharp = (await import("sharp")).default;
    return new Uint8Array(await sharp({ create: { width, height, channels: 3, background: "#335577" } })[format]().toBuffer());
  };

  it("accepts a real Clothsy picture and says how big it is", async () => {
    expect(await inspectResult(await real())).toEqual({ mime: "image/jpeg", width: 1024, height: 1536 });
  });

  it("refuses a picture that was cut off, even though the reader fills the rest with grey", async () => {
    const bytes = await real();
    await expect(inspectResult(bytes.subarray(0, Math.floor(bytes.length * 0.6)))).rejects.toMatchObject({ code: "corrupt" });
    await expect(inspectResult(bytes.subarray(0, 40))).rejects.toMatchObject({ code: "corrupt" });
  });

  it("refuses a picture it could not measure, before opening it", async () => {
    let opened = 0;
    globalThis.liarLiarPlatform = { jpeg: { ...jpeg, decode: (bytes) => (opened++, jpeg.decode(bytes)) } } as Platform;
    await expect(inspectResult(await plain(1600, 900, "jpeg"))).rejects.toMatchObject({ code: "too-many-pixels" });
    await expect(inspectResult(await plain(300, 400, "png"))).rejects.toMatchObject({ code: "unsupported" });
    await expect(inspectResult(new Uint8Array())).rejects.toMatchObject({ code: "empty" });
    expect(opened).toBe(0);
  });
});
