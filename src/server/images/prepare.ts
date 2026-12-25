/**
 * The only way image bytes from outside get into the app.
 * Uploads are decoded and re-encoded so nothing but pixels survives (no EXIF, GPS, XMP or ICC).
 * Try-on results are checked but never changed, because they are stored as evidence.
 * The type is always decided from the first bytes of the file, never from a name or a header.
 */
import type { ResizeOptions, SharpOptions } from "sharp";
import type { ContentHash } from "@/core/domain";
import type { Raster } from "@/core/image/raster";
import { platform } from "@/server/platform";
import { sha256Hex } from "@/server/store/memory-store";
import { loadSharp } from "./sharp";

export const MAX_UPLOAD_BYTES = 12 * 1024 * 1024;
export const MAX_INPUT_PIXELS = 40_000_000;
export const MAX_UPLOAD_SIDE = 1600;
export const MIN_UPLOAD_SIDE = 256;
export const MAX_PREPARED_BYTES = 4 * 1024 * 1024;
const QUALITIES: readonly number[] = [88, 80, 72, 64, 56, 48, 40];
const WHITE = { r: 255, g: 255, b: 255 };

export type ImageMime = "image/jpeg" | "image/png";

export type ImageProblemCode = "empty" | "too-large" | "unsupported" | "corrupt" | "too-small" | "too-many-pixels";

const MESSAGES: Record<ImageProblemCode, string> = {
  empty: "That file is empty. Please choose a photo.",
  "too-large": "That photo is too big. Please use one under 12 MB.",
  unsupported: "Please use a JPEG or PNG photo.",
  corrupt: "That photo looks damaged or incomplete. Please try another one.",
  "too-small": `That photo is too small. Please use one at least ${MIN_UPLOAD_SIDE} pixels on its shortest side.`,
  "too-many-pixels": "That photo has too many pixels for us to handle. Please use a smaller one.",
};

/** A refused image. The message is plain and safe to show a shopper. */
export class ImageProblem extends Error {
  readonly code: ImageProblemCode;

  constructor(code: ImageProblemCode, options?: { cause?: unknown }) {
    super(MESSAGES[code], options);
    this.name = "ImageProblem";
    this.code = code;
  }
}

export interface PreparedUpload {
  bytes: Uint8Array;
  mime: "image/jpeg";
  width: number;
  height: number;
  hash: ContentHash;
}

const PNG_SIGNATURE: readonly number[] = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];
const SHARP_FORMAT: Record<ImageMime, string> = { "image/jpeg": "jpeg", "image/png": "png" };

function sniff(bytes: Uint8Array): ImageMime | null {
  if (bytes.length >= 3 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) return "image/jpeg";
  if (bytes.length >= PNG_SIGNATURE.length && PNG_SIGNATURE.every((b, i) => bytes[i] === b)) return "image/png";
  return null;
}

function checkType(bytes: Uint8Array, maxBytes?: number): ImageMime {
  if (bytes.length === 0) throw new ImageProblem("empty");
  if (maxBytes !== undefined && bytes.length > maxBytes) throw new ImageProblem("too-large");
  const mime = sniff(bytes);
  if (mime === null) throw new ImageProblem("unsupported");
  return mime;
}

/** Decoder settings for untrusted files: a pixel cap, stop on any decode error, apply EXIF rotation. */
const INPUT: SharpOptions = { limitInputPixels: MAX_INPUT_PIXELS, failOn: "error", autoOrient: true };

function asProblem(error: unknown): ImageProblem {
  if (error instanceof ImageProblem) return error;
  const message = error instanceof Error ? error.message : "";
  return new ImageProblem(/pixel limit/i.test(message) ? "too-many-pixels" : "corrupt", { cause: error });
}

const guard = <T>(work: Promise<T>): Promise<T> =>
  work.catch((error: unknown) => {
    throw asProblem(error);
  });

/** Reads only the header: format, pixel count and the size as displayed after EXIF rotation. */
async function readHeader(bytes: Uint8Array, mime: ImageMime): Promise<{ width: number; height: number }> {
  const sharp = await loadSharp();
  const meta = await guard(sharp(bytes, INPUT).metadata());
  if (meta.format !== SHARP_FORMAT[mime]) throw new ImageProblem("unsupported");
  if (!(meta.width > 0 && meta.height > 0)) throw new ImageProblem("corrupt");
  if (meta.width * meta.height > MAX_INPUT_PIXELS) throw new ImageProblem("too-many-pixels");
  return { width: meta.autoOrient.width, height: meta.autoOrient.height };
}

const fitInside = (side: number): ResizeOptions => ({ width: side, height: side, fit: "inside", withoutEnlargement: true });

/**
 * Makes a shopper's photo safe to keep and send on: JPEG or PNG only, rotated upright, at most
 * 1600 px on the long side, transparency on white, re-encoded as JPEG with no metadata at all.
 */
export async function prepareUpload(bytes: Uint8Array): Promise<PreparedUpload> {
  const sharp = await loadSharp();
  const mime = checkType(bytes, MAX_UPLOAD_BYTES);
  const header = await readHeader(bytes, mime);
  if (Math.min(header.width, header.height) < MIN_UPLOAD_SIDE) throw new ImageProblem("too-small");

  const { data, info } = await guard(
    sharp(bytes, INPUT)
      .resize(fitInside(MAX_UPLOAD_SIDE))
      .flatten({ background: WHITE })
      .toColourspace("srgb")
      .removeAlpha()
      .raw({ depth: "uchar" })
      .toBuffer({ resolveWithObject: true }),
  );
  const { width, height } = info;
  if (info.channels !== 3 || data.length !== width * height * 3) throw new ImageProblem("corrupt");
  // A very long, thin photo can drop under the minimum once its long side is shrunk.
  if (Math.min(width, height) < MIN_UPLOAD_SIDE) throw new ImageProblem("too-small");

  // Encoding from bare pixels means no EXIF, XMP, IPTC or ICC data can be carried over.
  for (const quality of QUALITIES) {
    const jpeg = await guard(sharp(data, { raw: { width, height, channels: 3 } }).jpeg({ quality }).toBuffer());
    if (jpeg.length <= MAX_PREPARED_BYTES) {
      return { bytes: jpeg, mime: "image/jpeg", width, height, hash: sha256Hex(jpeg) };
    }
  }
  throw new ImageProblem("too-large");
}

/**
 * Checks a try-on result we must store unchanged: JPEG or PNG by content, under the pixel cap, and
 * every pixel decodes. Returns facts only, never bytes. Width and height are as displayed, after EXIF rotation.
 */
export async function inspectResult(bytes: Uint8Array): Promise<{ mime: ImageMime; width: number; height: number }> {
  const mime = checkType(bytes);
  const { width, height } = await readHeader(bytes, mime);
  // stats() reads every pixel, so a truncated or damaged file fails here.
  const sharp = await loadSharp();
  await guard(sharp(bytes, INPUT).stats());
  return { mime, width, height };
}

/** Opaque RGBA pixels for measuring: EXIF rotation applied, transparency on white, optionally shrunk to maxSide. */
export async function decodeRaster(bytes: Uint8Array, maxSide?: number): Promise<Raster> {
  if (maxSide !== undefined && !(Number.isInteger(maxSide) && maxSide > 0)) {
    throw new RangeError("maxSide must be a positive integer.");
  }
  const mime = checkType(bytes);
  const host = platform();
  if (host) {
    // Only our own pictures get here on such a host, and those are JPEGs of at most the size we measure at.
    const image = await guard(mime === "image/jpeg" ? host.jpeg.decode(bytes) : Promise.reject(new ImageProblem("unsupported")));
    if (maxSide !== undefined && Math.max(image.width, image.height) > maxSide) throw new ImageProblem("too-many-pixels");
    return image;
  }
  await readHeader(bytes, mime);
  const sharp = await loadSharp();
  let pipeline = sharp(bytes, INPUT);
  if (maxSide !== undefined) pipeline = pipeline.resize(fitInside(maxSide));
  const { data, info } = await guard(
    pipeline
      .flatten({ background: WHITE })
      .toColourspace("srgb")
      .removeAlpha()
      .ensureAlpha(1)
      .raw({ depth: "uchar" })
      .toBuffer({ resolveWithObject: true }),
  );
  if (info.channels !== 4 || data.length !== info.width * info.height * 4) throw new ImageProblem("corrupt");
  return { width: info.width, height: info.height, data: new Uint8ClampedArray(data) };
}
