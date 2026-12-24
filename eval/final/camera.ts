import { createRequire } from "node:module";
import { Worker, parentPort, workerData } from "node:worker_threads";
import sharp, { type Sharp } from "sharp";
import type { Raster } from "../../src/core/image/raster";

type Exposure = { svg: string } | { pixels: Uint8ClampedArray; blur: number; quality: number };
interface Request {
  exposure: Exposure;
  width: number;
  height: number;
  state: Int32Array;
  output: Uint8ClampedArray;
}

// Sharp is asynchronous. Keep one lab worker alive across frames so callers can
// pull a single decoded picture at a time through a synchronous generator.
let lab: Worker | undefined;
export function expose(width: number, height: number, exposure: Exposure): Raster {
  if (!lab) {
    const resolve = createRequire(import.meta.url).resolve;
    lab = new Worker('const { loader, file } = require("node:worker_threads").workerData; require(loader); require(file)', {
      eval: true,
      workerData: { finalCamera: true, loader: resolve("tsx/cjs"), file: resolve("./camera.ts") },
    });
    lab.unref();
  }
  const state = new Int32Array(new SharedArrayBuffer(4));
  const output = new Uint8ClampedArray(new SharedArrayBuffer(width * height * 4));
  lab.postMessage({ exposure, width, height, state, output } satisfies Request);
  if (Atomics.wait(state, 0, 0, 30_000) === "timed-out") throw new Error("Camera worker timed out");
  if (Atomics.load(state, 0) < 0) throw new Error(new TextDecoder().decode(output.slice(0, output.indexOf(0))));
  return { width, height, data: output };
}

if (workerData?.finalCamera === true && parentPort) {
  parentPort.on("message", async ({ exposure, width, height, state, output }: Request) => {
    try {
      let picture: Sharp;
      if ("svg" in exposure) {
        picture = sharp(Buffer.from(exposure.svg));
      } else {
        const frame = sharp(exposure.pixels, { raw: { width, height, channels: 4 } });
        if (exposure.blur) frame.blur(exposure.blur);
        else frame.sharpen();
        picture = sharp(await frame.jpeg({ quality: exposure.quality }).toBuffer());
      }
      output.set(await picture.ensureAlpha().raw().toBuffer());
      Atomics.store(state, 0, 1);
    } catch (error) {
      output.set(new TextEncoder().encode(String(error)).subarray(0, output.length - 1));
      Atomics.store(state, 0, -1);
    }
    Atomics.notify(state, 0);
  });
}
