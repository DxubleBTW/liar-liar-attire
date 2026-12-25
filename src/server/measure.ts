/** Turns result bytes into a reading. One place decides which checker reads which garment. */
import type { GarmentRef, Reading } from "@/core/domain";
import { readTestShirt } from "@/core/detector/read-shirt";
import type { Raster } from "@/core/image/raster";
import { calibrate, type Calibration } from "@/core/product/calibrate";
import { readProduct } from "@/core/product/read-product";
import { createDesign, SHIRT_VERSION, type DesignId, type ShirtVersion } from "@/core/shirt/design";
import type { ContentHash } from "@/core/domain";
import { drawingOf } from "./garments";
import { decodeRaster } from "./images/prepare";
import { loadSharp } from "./images/sharp";
import { platform } from "./platform";

/** Results are measured at this size at most. Bigger pictures cost time and add nothing. */
const MEASURE_SIDE = 1536;

export interface ShirtPicture { hash: ContentHash; bytes: Uint8Array; designId: DesignId; reading: Reading }

const rulers = new Map<ContentHash, Promise<Calibration | null>>();
const MAX_RULERS = 24;

/** Reading the ruler takes half a second, and every product on the same person needs the same one. */
function rulerOf(shirt: ShirtPicture, version: ShirtVersion): Promise<Calibration | null> {
  const hit = rulers.get(shirt.hash);
  if (hit) return hit;
  const made = decodeRaster(shirt.bytes, MEASURE_SIDE).then((image) => calibrate(image, createDesign(shirt.designId, undefined, version), shirt.reading));
  rulers.set(shirt.hash, made);
  made.catch(() => rulers.delete(shirt.hash));
  if (rulers.size > MAX_RULERS) rulers.delete(rulers.keys().next().value!);
  return made;
}

export async function measure(garment: GarmentRef, result: Uint8Array, photo: Uint8Array, shirt: ShirtPicture | null, version: ShirtVersion = SHIRT_VERSION): Promise<Reading> {
  const image = await decodeRaster(result, MEASURE_SIDE);
  const calibration = shirt && garment.kind !== "test-shirt" ? await rulerOf(shirt, version) : null;
  // An engine may return another size than the photo it got. The ruler and the photo are only useful at the same size.
  const sized = calibration ? await sameSize(result, image, calibration.image) : image;
  const before = await sameSize(photo, await decodeRaster(photo, MEASURE_SIDE), sized);
  const original = fits(before, sized) ? before : null;
  if (garment.kind === "test-shirt") return readTestShirt(image, createDesign(garment.id as DesignId, undefined, version), original);
  const reading = readProduct({ image: sized, before: original, calibration }, drawingOf(garment));
  return { ...reading, kind: garment.kind };
}

const fits = (a: Raster, b: Raster): boolean => a.width === b.width && a.height === b.height;

/**
 * Resizes to match when both have the same shape. Different shapes are left alone: stretching would invent fibs.
 * A host without sharp has only our own pictures, which are all the same size already.
 */
async function sameSize(bytes: Uint8Array, image: Raster, like: Raster): Promise<Raster> {
  if (fits(image, like) || Math.abs(image.width / image.height / (like.width / like.height) - 1) > 0.01 || platform()) return image;
  const sharp = await loadSharp();
  const { data, info } = await sharp(bytes).rotate().resize(like.width, like.height, { fit: "fill" }).flatten({ background: "#ffffff" }).ensureAlpha(1).raw().toBuffer({ resolveWithObject: true });
  return { width: info.width, height: info.height, data: new Uint8ClampedArray(data) };
}
