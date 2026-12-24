/** The one app per process, kept on globalThis so hot reloads in development do not make a second one. */
import { dataDir, getStore } from "@/server/store";
import { createApp, type App } from "./app";
import { logError } from "./http";
import { ownPhotoFolder } from "./photos";

declare global {
  var liarLiarApp: App | undefined;
}

/** Shopper photos go after 24 hours even when nobody visits. Requests to the live routes sweep too. */
const SWEEP_EVERY_MS = 10 * 60_000;

export function getApp(): App {
  if (!globalThis.liarLiarApp) {
    const app = createApp({ store: getStore(), env: process.env, ownPhotos: ownPhotoFolder(dataDir()) });
    globalThis.liarLiarApp = app;
    const sweep = (): void => void app.tries.sweep().catch((error: unknown) => logError("live-sweep", error));
    sweep();
    setInterval(sweep, SWEEP_EVERY_MS).unref();
  }
  return globalThis.liarLiarApp;
}
