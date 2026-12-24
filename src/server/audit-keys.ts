/**
 * Who may change a check. A check's address can be shared for reading, so changing it needs a second secret: a key
 * kept in a cookie by the browser that started the check. Only the key's SHA-256 is stored.
 */
import { createHash, randomBytes, timingSafeEqual } from "node:crypto";
import { z } from "zod";
import type { RecordStore } from "./contracts";

const COLLECTION = "audit-keys";
/** Browsers that may edit one check. The first is never dropped. */
const MOST_KEYS = 20;
/** Unlock links that still work. Older ones nobody opened stop working. */
const MOST_LINKS = 5;
const COOKIE_SECONDS = 180 * 24 * 3600;
const HashesSchema = z.array(z.string().regex(/^[a-f0-9]{64}$/));
const KeysSchema = z.object({ hashes: HashesSchema, links: HashesSchema.default([]) });
type Keys = z.infer<typeof KeysSchema>;

const hashOf = (key: string): string => createHash("sha256").update(key).digest("hex");
const sameHash = (a: string, b: string): boolean => timingSafeEqual(Buffer.from(a, "hex"), Buffer.from(b, "hex"));
export const editCookieName = (auditId: string): string => `lla_edit_${auditId}`;

export interface AuditKeys {
  /** Makes a browser's key for this check. The caller hands it over once: it cannot be read back. */
  issue(auditId: string): Promise<string>;
  /** Makes the key for an unlock link. It only works in `exchange`. */
  issueLink(auditId: string): Promise<string>;
  fits(auditId: string, key: string): Promise<boolean>;
  /** Swaps an unlock link for a browser's key, so the link works once. Null when the link does not fit. */
  exchange(auditId: string, key: string): Promise<string | null>;
  /** Reads a Cookie header. False when there is no key, a wrong key, or the check never had one. */
  mayEdit(auditId: string, cookieHeader: string | null): Promise<boolean>;
  forget(auditId: string): Promise<void>;
}

export function createAuditKeys(records: RecordStore): AuditKeys {
  const parse = (value: unknown): Keys => {
    const saved = KeysSchema.safeParse(value);
    return saved.success ? saved.data : { hashes: [], links: [] };
  };
  const read = async (auditId: string): Promise<Keys> => parse(await records.read(COLLECTION, auditId));
  const holds = (hashes: readonly string[], key: string): boolean => key !== "" && hashes.some((h) => sameHash(h, hashOf(key)));
  const newKey = (): string => randomBytes(32).toString("base64url");
  const withBrowser = (hashes: readonly string[], key: string): string[] => {
    const [first, ...rest] = [...hashes, hashOf(key)];
    return first === undefined ? rest : [first, ...rest.slice(-(MOST_KEYS - 1))];
  };
  const fits = async (auditId: string, key: string): Promise<boolean> => holds((await read(auditId)).hashes, key);
  return {
    async issue(auditId) {
      const key = newKey();
      await records.update(COLLECTION, auditId, (current) => {
        const { hashes, links } = parse(current);
        return { hashes: withBrowser(hashes, key), links };
      });
      return key;
    },
    async issueLink(auditId) {
      const key = newKey();
      await records.update(COLLECTION, auditId, (current) => {
        const { hashes, links } = parse(current);
        return { hashes, links: [...links, hashOf(key)].slice(-MOST_LINKS) };
      });
      return key;
    },
    fits,
    async exchange(auditId, key) {
      // Checked first, so a wrong link never creates a record.
      if (!holds((await read(auditId)).links, key)) return null;
      const next = newKey();
      let swapped = false;
      await records.update(COLLECTION, auditId, (current) => {
        const { hashes, links } = parse(current);
        swapped = holds(links, key);
        return swapped ? { hashes: withBrowser(hashes, next), links: links.filter((h) => !sameHash(h, hashOf(key))) } : { hashes, links };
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
