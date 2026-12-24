import sharp from "sharp";
import { beforeAll, describe, expect, it } from "vitest";
import type { CheckId, GarmentRef, Reading } from "@/core/domain";
import { photoOf, seedOf } from "@/sample/scenario";
import type { ImageInput, TryOnRequest } from "@/server/contracts";
import { measure, type ShirtPicture } from "@/server/measure";
import { createPhotoSource } from "@/server/photos";
import { createSimulatedProvider } from "@/server/providers/simulated";
import { sha256Hex } from "@/server/store/memory-store";

const SHIRT: GarmentRef = { kind: "test-shirt", id: "blocks" };
const TEE: GarmentRef = { kind: "product", id: "halfmoon-logo-tee" };
const CHECKS: CheckId[] = ["place", "color", "length", "silhouette", "print", "logo", "outfit"];

/** The honest simulator with the same light and seed as the person's photo, like the sample audits. */
const provider = createSimulatedProvider({ plan: (r) => ({ lies: [], harmless: photoOf(r.personId), seed: seedOf(r.personId) }) });

let photo: ImageInput;
let shirt: ShirtPicture;
let tee: Uint8Array;

async function tryOn(garment: GarmentRef): Promise<Uint8Array> {
  const request: TryOnRequest = { personId: "m1", garment, repeat: 1, person: photo, garmentImage: photo, title: "Test garment", purpose: "demo" };
  const progress = await provider.start(request);
  if (progress.status !== "finished" || progress.outcome.status !== "success") throw new Error(`The simulator did not draw ${garment.id}.`);
  return progress.outcome.bytes;
}
const outcomes = (r: Reading): [CheckId, string][] => r.findings.map((f) => [f.check, f.outcome]);
const outcomeOf = (r: Reading, check: CheckId): string | undefined => r.findings.find((f) => f.check === check)?.outcome;

beforeAll(async () => {
  photo = (await createPhotoSource({ uploads: null }).photo("m1"))!;
  const shirtBytes = await tryOn(SHIRT);
  shirt = { hash: sha256Hex(shirtBytes), bytes: shirtBytes, designId: "blocks", reading: await measure(SHIRT, shirtBytes, photo.bytes, null) };
  tee = await tryOn(TEE);
});

describe("measure with real simulated pictures", () => {
  it("finds no change on an honest product on m1, and could check its shape and color", async () => {
    const r = await measure(TEE, tee, photo.bytes, shirt);
    expect([r.kind, r.imageWidth, r.imageHeight]).toEqual(["product", 768, 1152]);
    expect(r.findings.map((f) => f.check)).toEqual(CHECKS);
    expect(r.findings.filter((f) => f.outcome === "changed")).toEqual([]);
    expect([outcomeOf(r, "color"), outcomeOf(r, "length"), outcomeOf(r, "silhouette")]).toEqual(["ok", "ok", "ok"]);
  });

  it("still reads a result returned at half size, at the size of the shirt picture", async () => {
    const half = new Uint8Array(await sharp(tee).resize(384, 576).jpeg({ quality: 92 }).toBuffer());
    const r = await measure(TEE, half, photo.bytes, shirt);
    expect([r.kind, r.imageWidth, r.imageHeight]).toEqual(["product", 768, 1152]);
    expect(r.findings.map((f) => f.check)).toEqual(CHECKS);
    expect(r.findings.filter((f) => f.outcome === "changed")).toEqual([]);
  });

  it("says unchecked for length and outline on a square result instead of a fib", async () => {
    const square = new Uint8Array(await sharp(tee).resize(768, 768, { fit: "fill" }).jpeg({ quality: 92 }).toBuffer());
    const r = await measure(TEE, square, photo.bytes, shirt);
    expect([r.imageWidth, r.imageHeight]).toEqual([768, 768]);
    expect([outcomeOf(r, "length"), outcomeOf(r, "silhouette")]).toEqual(["unchecked", "unchecked"]);
    expect(r.findings.filter((f) => f.outcome === "changed")).toEqual([]);
  });

  it("calls nothing ok without a shirt picture, because every product check needs the ruler", async () => {
    const r = await measure(TEE, tee, photo.bytes, null);
    expect(outcomes(r)).toEqual(CHECKS.map((c) => [c, "unchecked"]));
  });
});
