/**
 * Who may change a check. A check's address can be shared for reading, so changing it needs a second secret: a key
 * kept in a cookie by the browser that started the check. Only the key's SHA-256 is stored.
 */
import { createHash, randomBytes, timingSafeEqual } from "node:crypto";
import { z } from "zod";
import type { RecordStore } from "./contracts";

const COLLECTION = "audit-keys";
/** Several browsers can hold a key to one check, for example after a second unlock link. The oldest drop out. */
const MOST_KEYS = 5;
const COOKIE_SECONDS = 180 * 24 * 3600;
const KeysSchema = z.object({ hashes: z.array(z.string().regex(/^[a-f0-9]{64}$/)) });

const hashOf = (key: string): string => createHash("sha256").update(key).digest("hex");
const sameHash = (a: string, b: string): boolean => timingSafeEqual(Buffer.from(a, "hex"), Buffer.from(b, "hex"));
export const editCookieName = (auditId: string): string => `lla_edit_${auditId}`;

export interface AuditKeys {
  /** Makes a new key for this check. The caller hands it over once: it cannot be read back. */
  issue(auditId: string): Promise<string>;
  fits(auditId: string, key: string): Promise<boolean>;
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
  return {
    async issue(auditId) {
      const key = randomBytes(32).toString("base64url");
      await records.update(COLLECTION, auditId, (current) => {
        const saved = KeysSchema.safeParse(current);
        return { hashes: [...(saved.success ? saved.data.hashes : []), hashOf(key)].slice(-MOST_KEYS) };
      });
      return key;
    },
    fits,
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
