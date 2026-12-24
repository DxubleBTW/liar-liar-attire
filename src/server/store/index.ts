import "server-only";
import path from "node:path";
import { createFileStore } from "./file-store";
import type { Store } from "./memory-store";

export { createFileStore } from "./file-store";
export { createMemoryStore, type Store } from "./memory-store";

let shared: Store | undefined;

/** Where audits, saved results and the credit ledger are kept. */
export const dataDir = (): string => process.env.DATA_DIR || path.join(process.cwd(), ".data");

/** The app's one file store, kept in DATA_DIR or <cwd>/.data. */
export function getStore(): Store {
  shared ??= createFileStore(dataDir());
  return shared;
}
