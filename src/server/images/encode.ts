/** Turns pictures we drew ourselves into JPEG files. */
import type { Raster } from "@/core/image/raster";
import { platform } from "@/server/platform";
import { loadSharp } from "./sharp";

export async function encodeJpeg(image: Raster, quality: number): Promise<Uint8Array> {
  const host = platform();
  if (host) return host.jpeg.encode(image, quality);
  const sharp = await loadSharp();
  const pixels = Buffer.from(image.data.buffer, image.data.byteOffset, image.data.byteLength);
  return new Uint8Array(await sharp(pixels, { raw: { width: image.width, height: image.height, channels: 4 } }).removeAlpha().jpeg({ quality }).toBuffer());
}
