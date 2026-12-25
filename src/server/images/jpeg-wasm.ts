/** Our own JPEGs without a native library, for hosts that run WebAssembly only. Tested against sharp in tests/server/jpeg-wasm.test.ts. */
import decodeJpeg, { init as startDecoder } from "@jsquash/jpeg/decode.js";
import encodeJpeg, { init as startEncoder } from "@jsquash/jpeg/encode.js";
import type { JpegCodec } from "@/server/platform";

/** Plain JPEG as sharp writes it. The library's own defaults make smaller files with other pixels. */
const LIKE_SHARP = { progressive: false, optimize_coding: true, quant_table: 0, auto_subsample: false, chroma_subsample: 2 } as const;

const pixels = (data: Uint8ClampedArray, width: number, height: number): ImageData => ({ data, width, height, colorSpace: "srgb" }) as ImageData;

export function createWasmJpeg(modules: { decoder: WebAssembly.Module; encoder: WebAssembly.Module }): JpegCodec {
  let started: Promise<unknown> | undefined;
  const ready = (): Promise<unknown> => (started ??= Promise.all([startDecoder(modules.decoder), startEncoder(modules.encoder)]));
  return {
    async decode(bytes) {
      await ready();
      const { data, width, height } = await decodeJpeg(Uint8Array.from(bytes).buffer);
      return { width, height, data: new Uint8ClampedArray(data) };
    },
    async encode({ data, width, height }, quality) {
      await ready();
      return new Uint8Array(await encodeJpeg(pixels(data as Uint8ClampedArray, width, height), { ...LIKE_SHARP, quality }));
    },
  };
}
