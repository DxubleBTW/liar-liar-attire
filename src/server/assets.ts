/** Files that ship with the app, by their name inside the assets folder. */
import { readFile } from "node:fs/promises";
import path from "node:path";
import { platform } from "./platform";

export const assetsFolder = (): string => path.join(process.cwd(), "assets");

export async function readAsset(name: string): Promise<Uint8Array> {
  const host = platform();
  if (!host) return new Uint8Array(await readFile(path.join(assetsFolder(), name)));
  const bytes = await host.asset(name);
  // The same error a missing file gives, so callers need to know only one.
  if (!bytes) throw Object.assign(new Error(`There is no ${name} among the app's files.`), { code: "ENOENT" });
  return bytes;
}
