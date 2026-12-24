/**
 * Who may change a check. A check's address can be shared for reading, so changing it needs a second secret: a key
 * kept in a cookie by the browser that started the check. Only the key's SHA-256 is stored.
 */
import { createHash, randomBytes, timingSafeEqual } from "node:crypto";
import { z } from "zod";
import type { RecordStore } from "./contracts";

const COLLECTION = "audit-keys";
/** Keys per check: the browsers that may edit it and unlock links nobody opened. The first is never dropped. */
const MOST_KEYS = 20;
const COOKIE_SECONDS = 180 * 24 * 3600;
const KeysSchema = z.object({ hashes: z.array(z.string().regex(/^[a-f0-9]{64}$/)) });

const hashOf = (key: string): string => createHash("sha256").update(key).digest("hex");
const sameHash = (a: string, b: string): boolean => timingSafeEqual(Buffer.from(a, "hex"), Buffer.from(b, "hex"));
export const editCookieName = (auditId: string): string => `lla_edit_${auditId}`;

export interface AuditKeys {
  /** Makes a new key for this check. The caller hands it over once: it cannot be read back. */
  issue(auditId: string): Promise<string>;
  fits(auditId: string, key: string): Promise<boolean>;
  /** Swaps a key from an unlock link for a new one, so the link works once. Null when the key does not fit. */
  exchange(auditId: string, key: string): Promise<string | null>;
  /** Reads a Cookie header. False when there is no key, a wrong key, or the check never had one. */
  mayEdit(auditId: string, cookieHeader: string | null): Promise<boolean>;
  forget(auditId: string): Promise<void>;
}

export function createAuditKeys(records: RecordStore): AuditKeys {
  const fits = async (auditId: string, key: string): Promise<boolean> => {
    const saved = KeysSchema.safeParse(await records.read(COLLECTION, auditId));
    if (!saved.success || key === "") return false;
    const hash = hashOf(key);
    return saved.data.hashes.some((h) => sameHash(h, hash));
  };
  const newKey = (): string => randomBytes(32).toString("base64url");
  return {
    async issue(auditId) {
      const key = newKey();
      await records.update(COLLECTION, auditId, (current) => {
        const saved = KeysSchema.safeParse(current);
        const [first, ...rest] = [...(saved.success ? saved.data.hashes : []), hashOf(key)];
        return { hashes: first === undefined ? rest : [first, ...rest.slice(-(MOST_KEYS - 1))] };
      });
      return key;
    },
    fits,
    async exchange(auditId, key) {
      // Checked first, so a wrong link never creates a record.
      if (!(await fits(auditId, key))) return null;
      const [old, next] = [hashOf(key), newKey()];
      let swapped = false;
      await records.update(COLLECTION, auditId, (current) => {
        const saved = KeysSchema.safeParse(current);
        const hashes = saved.success ? saved.data.hashes : [];
        swapped = hashes.some((h) => sameHash(h, old));
        return { hashes: hashes.map((h) => (sameHash(h, old) ? hashOf(next) : h)) };
      });
      return swapped ? next : null;
    },
    async mayEdit(auditId, cookieHeader) {
      const name = `${editCookieName(auditId)}=`;
      const found = (cookieHeader ?? "").split(";").map((part) => part.trim()).find((part) => part.startsWith(name));
      return found === undefined ? false : fits(auditId, found.slice(name.length));
    },
    forget: (auditId) => records.delete(COLLECTION, auditId),
  };
}

/** Lax, so a shared link opened from an email still shows the owner their buttons. Changes also check the Origin. */
export function editCookie(request: Request, auditId: string, key: string): string {
  const secure = new URL(request.url).protocol === "https:" || request.headers.get("x-forwarded-proto") === "https";
  return `${editCookieName(auditId)}=${key}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${COOKIE_SECONDS}${secure ? "; Secure" : ""}`;
}
