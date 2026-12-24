import { deflateSync } from "node:zlib";
import sharp from "sharp";
import { describe, expect, it } from "vitest";
import { seededRandom } from "@/core/image/raster";
import { ImageProblem, decodeRaster, inspectResult, prepareUpload } from "@/server/images/prepare";
import { sha256Hex } from "@/server/store/memory-store";

const MB = 1024 * 1024;

/** Random RGB pixels, so JPEGs are large and truncation hits real image data. */
function noise(width: number, height: number, seed = 1): Buffer {
  const random = seededRandom(seed);
  const data = Buffer.alloc(width * height * 3);
  for (let i = 0; i < data.length; i++) data[i] = Math.floor(random() * 256);
  return data;
}
const noisy = (width: number, height: number) => sharp(noise(width, height), { raw: { width, height, channels: 3 } });
const noiseJpeg = (width: number, height: number): Promise<Buffer> => noisy(width, height).jpeg({ quality: 90 }).toBuffer();

/** RGBA PNG whose left half is fully transparent and right half opaque red. */
async function halfTransparentPng(width: number, height: number): Promise<Buffer> {
  const data = Buffer.alloc(width * height * 4);
  for (let y = 0; y < height; y++) {
    for (let x = width / 2; x < width; x++) data.set([255, 0, 0, 255], (y * width + x) * 4);
  }
  return sharp(data, { raw: { width, height, channels: 4 } }).png().toBuffer();
}

const CRC_TABLE = Array.from({ length: 256 }, (_, n) => {
  let c = n;
  for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  return c >>> 0;
});
function crc32(bytes: Uint8Array): number {
  let c = 0xffffffff;
  for (const b of bytes) c = CRC_TABLE[(c ^ b) & 0xff]! ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}
function pngChunk(type: string, data: Uint8Array): Buffer {
  const body = Buffer.concat([Buffer.from(type, "latin1"), data]);
  const length = Buffer.alloc(4);
  length.writeUInt32BE(data.length);
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(body));
  return Buffer.concat([length, body, crc]);
}
/** A tiny file whose header claims 20000 x 20000 pixels (400 million). */
function bombPng(): Buffer {
  const side = 20_000;
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(side, 0);
  ihdr.writeUInt32BE(side, 4);
  ihdr.set([8, 0, 0, 0, 0], 8); // 8-bit greyscale, no interlace
  const signature = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
  const idat = deflateSync(Buffer.alloc((side + 1) * 4));
  return Buffer.concat([signature, pngChunk("IHDR", ihdr), pngChunk("IDAT", idat), pngChunk("IEND", new Uint8Array())]);
}

async function problemCode(work: Promise<unknown>): Promise<string> {
  try {
    await work;
  } catch (error) {
    if (error instanceof ImageProblem) return error.code;
    throw error;
  }
  throw new Error("expected an ImageProblem");
}

const HTML = Buffer.from("<!doctype html><html><body><script>alert(1)</script></body></html>");

describe("prepareUpload", () => {
  it("removes EXIF, GPS, XMP and ICC data and applies the EXIF rotation", async () => {
    const input = await noisy(900, 600)
      .jpeg({ quality: 90 })
      .withMetadata({ orientation: 6 })
      .withIccProfile("p3")
      .withExif({ IFD0: { Copyright: "LLA-OWNER-NAME" }, IFD3: { GPSLatitudeRef: "N", GPSMapDatum: "LLA-GPS-DATUM" } })
      .withXmp('<x:xmpmeta xmlns:x="adobe:ns:meta/"><lla>LLA-XMP-SECRET</lla></x:xmpmeta>')
      .toBuffer();
    const before = await sharp(input).metadata();
    expect(before.orientation).toBe(6);
    expect(before.exif?.includes("LLA-GPS-DATUM")).toBe(true);
    expect(before.exif?.includes("LLA-OWNER-NAME")).toBe(true);
    expect(before.xmpAsString).toContain("LLA-XMP-SECRET");
    expect(before.icc).toBeDefined();

    const out = await prepareUpload(input);
    const after = await sharp(out.bytes).metadata();
    expect(after.format).toBe("jpeg");
    expect(after.exif).toBeUndefined();
    expect(after.xmp).toBeUndefined();
    expect(after.iptc).toBeUndefined();
    expect(after.icc).toBeUndefined();
    expect(after.orientation).toBeUndefined();
    const raw = Buffer.from(out.bytes);
    for (const secret of ["LLA-GPS-DATUM", "LLA-OWNER-NAME", "LLA-XMP-SECRET", "Exif"]) {
      expect(raw.includes(secret)).toBe(false);
    }
    expect([out.width, out.height]).toEqual([600, 900]);
    expect([after.width, after.height]).toEqual([600, 900]);
    expect(out.mime).toBe("image/jpeg");
    expect(out.hash).toBe(sha256Hex(out.bytes));
  });

  it("accepts a PNG by its content alone and flattens transparency onto white", async () => {
    const out = await prepareUpload(await halfTransparentPng(400, 300));
    expect(out.mime).toBe("image/jpeg");
    expect([...out.bytes.slice(0, 3)]).toEqual([0xff, 0xd8, 0xff]);
    const { data, info } = await sharp(out.bytes).raw().toBuffer({ resolveWithObject: true });
    const at = (x: number, y: number): number[] => [...data.subarray((y * info.width + x) * 3, (y * info.width + x) * 3 + 3)];
    for (const v of at(50, 150)) expect(v).toBeGreaterThan(245);
    const red = at(350, 150);
    expect(red[0]).toBeGreaterThan(230);
    expect(red[1]).toBeLessThan(30);
  });

  it("shrinks the long side to 1600 px and keeps the result under 4 MB", async () => {
    const wide = await prepareUpload(await noiseJpeg(3200, 2000));
    expect([wide.width, wide.height]).toEqual([1600, 1000]);
    const square = await prepareUpload(await noisy(1600, 1600).png().toBuffer());
    expect([square.width, square.height]).toEqual([1600, 1600]);
    expect(square.bytes.length).toBeLessThanOrEqual(4 * MB);
  });

  it("refuses an HTML file, an SVG and a GIF", async () => {
    expect(await problemCode(prepareUpload(HTML))).toBe("unsupported");
    expect(await problemCode(prepareUpload(Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"/>')))).toBe("unsupported");
    const gif = await sharp({ create: { width: 300, height: 300, channels: 3, background: "#123456" } }).gif().toBuffer();
    expect(await problemCode(prepareUpload(gif))).toBe("unsupported");
  });

  it("refuses an empty file and one over 12 MB", async () => {
    expect(await problemCode(prepareUpload(new Uint8Array()))).toBe("empty");
    const big = new Uint8Array(12 * MB + 1);
    big.set([0xff, 0xd8, 0xff, 0xe0]);
    expect(await problemCode(prepareUpload(big))).toBe("too-large");
  });

  it("refuses a truncated JPEG", async () => {
    const full = await noiseJpeg(800, 800);
    expect(await problemCode(prepareUpload(full.subarray(0, Math.floor(full.length * 0.6))))).toBe("corrupt");
  });

  it("refuses a decompression-bomb PNG quickly", async () => {
    const started = performance.now();
    expect(await problemCode(prepareUpload(bombPng()))).toBe("too-many-pixels");
    expect(performance.now() - started).toBeLessThan(2000);
  });

  it("refuses photos whose short side is under 256 px, before or after shrinking", async () => {
    expect(await problemCode(prepareUpload(await noiseJpeg(300, 200)))).toBe("too-small");
    expect(await problemCode(prepareUpload(await noiseJpeg(4000, 300)))).toBe("too-small");
  });

  it("gives plain messages a shopper can read", async () => {
    try {
      await prepareUpload(HTML);
      expect.unreachable();
    } catch (error) {
      expect(error).toBeInstanceOf(ImageProblem);
      if (error instanceof ImageProblem) expect(error.message).toBe("Please use a JPEG or PNG photo.");
    }
  });
});

describe("inspectResult", () => {
  it("reports type and size and leaves the bytes untouched", async () => {
    const png = await halfTransparentPng(320, 240);
    const copy = Uint8Array.from(png);
    const info = await inspectResult(png);
    expect(info).toEqual({ mime: "image/png", width: 320, height: 240 });
    expect(Uint8Array.from(png)).toEqual(copy);

    const jpeg = await noiseJpeg(500, 400);
    const jpegCopy = Uint8Array.from(jpeg);
    expect(await inspectResult(jpeg)).toEqual({ mime: "image/jpeg", width: 500, height: 400 });
    expect(Uint8Array.from(jpeg)).toEqual(jpegCopy);
  });

  it("reports the size as displayed, after EXIF rotation", async () => {
    const rotated = await noisy(500, 400).jpeg().withMetadata({ orientation: 6 }).toBuffer();
    expect(await inspectResult(rotated)).toEqual({ mime: "image/jpeg", width: 400, height: 500 });
  });

  it("throws for truncated, foreign and oversized files", async () => {
    const jpeg = await noiseJpeg(800, 800);
    expect(await problemCode(inspectResult(jpeg.subarray(0, Math.floor(jpeg.length * 0.6))))).toBe("corrupt");
    const png = await noisy(800, 800).png().toBuffer();
    expect(await problemCode(inspectResult(png.subarray(0, Math.floor(png.length * 0.6))))).toBe("corrupt");
    expect(await problemCode(inspectResult(HTML))).toBe("unsupported");
    expect(await problemCode(inspectResult(new Uint8Array()))).toBe("empty");
    expect(await problemCode(inspectResult(bombPng()))).toBe("too-many-pixels");
  });
});

describe("decodeRaster", () => {
  it("returns opaque RGBA with transparency flattened on white", async () => {
    const raster = await decodeRaster(await halfTransparentPng(40, 20));
    expect([raster.width, raster.height]).toEqual([40, 20]);
    expect(raster.data).toBeInstanceOf(Uint8ClampedArray);
    expect(raster.data.length).toBe(40 * 20 * 4);
    expect([...raster.data.subarray(0, 4)]).toEqual([255, 255, 255, 255]);
    const right = (10 * 40 + 30) * 4;
    expect([...raster.data.subarray(right, right + 4)]).toEqual([255, 0, 0, 255]);
  });

  it("applies EXIF rotation and shrinks to maxSide", async () => {
    const rotated = await noisy(500, 400).jpeg().withMetadata({ orientation: 6 }).toBuffer();
    const full = await decodeRaster(rotated);
    expect([full.width, full.height]).toEqual([400, 500]);
    const small = await decodeRaster(rotated, 100);
    expect([small.width, small.height]).toEqual([80, 100]);
    expect(small.data.length).toBe(80 * 100 * 4);
  });

  it("throws ImageProblem for bad input", async () => {
    expect(await problemCode(decodeRaster(HTML))).toBe("unsupported");
    expect(await problemCode(decodeRaster(bombPng()))).toBe("too-many-pixels");
  });
});
