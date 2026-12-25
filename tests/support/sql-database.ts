import { DatabaseSync } from "node:sqlite";
import type { SqlDatabase } from "@/server/store/sql-store";

/** SQLite in memory behind the few calls Cloudflare's database has. Like there, a picture comes back as an ArrayBuffer. */
export function sqlDatabase(): SqlDatabase {
  const db = new DatabaseSync(":memory:");
  return {
    exec(query, ...values) {
      const rows = db.prepare(query).all(...values.map((v) => (v instanceof ArrayBuffer ? new Uint8Array(v) : v)));
      const plain = rows.map((row) => Object.fromEntries(Object.entries(row).map(([k, v]) => [k, v instanceof Uint8Array ? Uint8Array.from(v).buffer : v])));
      return { toArray: () => plain };
    },
  };
}
