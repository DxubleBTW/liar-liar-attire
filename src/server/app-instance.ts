/** The one app per process, kept on globalThis so hot reloads in development do not make a second one. */
import { getStore } from "@/server/store";
import { createApp, type App } from "./app";

declare global {
  var liarLiarApp: App | undefined;
}

export function getApp(): App {
  globalThis.liarLiarApp ??= createApp({ store: getStore(), env: process.env });
  return globalThis.liarLiarApp;
}
