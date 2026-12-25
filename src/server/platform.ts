/**
 * What a host without Node's disk and without a native picture library brings along. Cloudflare is one: its entry
 * (cloudflare/worker.ts) sets this before the app starts. Everywhere else it stays unset, and the app uses files and sharp.
 */
import type { Raster } from "@/core/image/raster";
import type { Store } from "./store/memory-store";

/** Reads and writes JPEGs we made or bought. Pictures from visitors never come this way: those need sharp. */
export interface JpegCodec {
  /** Opaque RGBA pixels, at the size of the file. */
  decode(bytes: Uint8Array): Promise<Raster>;
  encode(image: Raster, quality: number): Promise<Uint8Array>;
}

export interface Platform {
  readonly store: Store;
  readonly jpeg: JpegCodec;
  /** A file from the assets folder, such as "people/p1.jpg", or null when there is none. */
  asset(name: string): Promise<Uint8Array | null>;
  /** Moves a judge's check forward until it is finished, also when nobody has its page open. */
  finishLater(id: string): Promise<void>;
}

declare global {
  var liarLiarPlatform: Platform | undefined;
}

export const platform = (): Platform | undefined => globalThis.liarLiarPlatform;

/** Lets other requests run, and lets the clock move: on Cloudflare time stands still while code computes. */
export const breathe = (): Promise<void> => new Promise((resolve) => setTimeout(resolve, 0));
