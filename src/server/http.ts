/**
 * Small helpers every route shares: error replies, who the client is, same-origin checks and bodies with a size limit.
 * Error messages are written for shop workers and shoppers, and never carry server details.
 */
import { createHash } from "node:crypto";
import type { z } from "zod";
import type { ApiError } from "@/shared/api";
import type { RateLimiter } from "./rate-limit";

export type ErrorCode = ApiError["error"]["code"];

export const MAX_JSON_BYTES = 64 * 1024;

export const MESSAGES = {
  server: "Something went wrong on our side. Nothing was charged for this step.",
  badRequest: "Some details in this request are missing or not right. Please check them and try again.",
  wrongOrigin: "This request did not come from this app's own pages, so it was not run.",
  tooLarge: "This request is too large.",
  tooMany: "Too many requests in a short time. Please wait a little, then try again.",
  notFound: "We could not find that.",
  sampleReadOnly: "The sample audit cannot be changed here. Start your own check to keep decisions.",
} as const;

const JSON_HEADERS = { "content-type": "application/json; charset=utf-8", "cache-control": "no-store" } as const;

export function json(body: unknown, status = 200, headers: Record<string, string> = {}): Response {
  return new Response(JSON.stringify(body), { status, headers: { ...JSON_HEADERS, ...headers } });
}

export function apiError(status: number, code: ErrorCode, message: string, retryAfter?: number): Response {
  const body: ApiError = { error: { code, message, ...(retryAfter === undefined ? {} : { retryAfter }) } };
  return json(body, status, retryAfter === undefined ? {} : { "retry-after": String(retryAfter) });
}

export const badRequest = (message: string = MESSAGES.badRequest): Response => apiError(400, "bad-request", message);
export const notFound = (message: string = MESSAGES.notFound): Response => apiError(404, "not-found", message);
export const tooLarge = (message: string = MESSAGES.tooLarge): Response => apiError(413, "too-large", message);
export const tooMany = (retryAfter: number): Response => apiError(429, "too-many-requests", MESSAGES.tooMany, Math.max(1, Math.ceil(retryAfter)));
export const noContent = (): Response => new Response(null, { status: 204, headers: { "cache-control": "no-store" } });

/** Only the error's name is logged: messages can hold paths, URLs or keys. */
export function logError(route: string, error: unknown): void {
  console.error(route, error instanceof Error ? error.name : typeof error);
}

/** Runs a route and turns anything unexpected into the one safe 500 reply. */
export async function guarded(route: string, work: () => Promise<Response>): Promise<Response> {
  try {
    return await work();
  } catch (error) {
    logError(route, error);
    return apiError(500, "server", MESSAGES.server);
  }
}

// ------------------------------------------------------------------ who is asking
/**
 * A hash of the client's address. Behind a trusted proxy that is the first x-forwarded-for entry; otherwise every
 * client shares the key "local", because a header anyone can send cannot be trusted to tell them apart.
 */
export function clientKey(request: Request, trustProxy: boolean): string {
  const forwarded = trustProxy ? (request.headers.get("x-forwarded-for")?.split(",")[0]?.trim() ?? "") : "";
  return createHash("sha256").update(forwarded || "local").digest("hex");
}

/** A 429 reply when the client is over the limit, otherwise null. */
export function limit(limiter: RateLimiter, key: string): Response | null {
  const take = limiter.take(key);
  return take.ok ? null : tooMany(take.retryAfterSeconds);
}

/** Changes must come from our own pages. Requests without an origin header (curl, same-origin GET) pass. */
export function wrongOrigin(request: Request): Response | null {
  const origin = request.headers.get("origin");
  if (origin === null) return null;
  const host = request.headers.get("host");
  let originHost: string | null = null;
  try {
    originHost = new URL(origin).host;
  } catch {
    originHost = null;
  }
  return host !== null && originHost !== null && originHost === host.toLowerCase() ? null : apiError(403, "bad-request", MESSAGES.wrongOrigin);
}

// ------------------------------------------------------------------ bodies
/** Reads at most maxBytes of the body. Counts bytes as they arrive, so a wrong content-length cannot get past it. */
export async function readLimited(request: Request, maxBytes: number): Promise<Uint8Array | null> {
  const declared = Number(request.headers.get("content-length"));
  if (Number.isFinite(declared) && declared > maxBytes) return null;
  if (request.body === null) return new Uint8Array(0);
  const reader = request.body.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    total += value.length;
    if (total > maxBytes) {
      await reader.cancel().catch(() => undefined);
      return null;
    }
    chunks.push(value);
  }
  const bytes = new Uint8Array(total);
  let offset = 0;
  for (const chunk of chunks) {
    bytes.set(chunk, offset);
    offset += chunk.length;
  }
  return bytes;
}

export type Parsed<T> = { ok: true; value: T } | { ok: false; reply: Response };

/** A JSON body of at most 64 KB that matches the schema. */
export async function readJson<S extends z.ZodType>(request: Request, schema: S): Promise<Parsed<z.output<S>>> {
  const bytes = await readLimited(request, MAX_JSON_BYTES);
  if (bytes === null) return { ok: false, reply: tooLarge() };
  let raw: unknown;
  try {
    raw = JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(bytes));
  } catch {
    return { ok: false, reply: badRequest() };
  }
  const parsed = schema.safeParse(raw);
  return parsed.success ? { ok: true, value: parsed.data } : { ok: false, reply: badRequest() };
}

/** A route parameter as written, decoded once. Badly encoded text is kept as it is and fails later checks. */
export function decodeParam(value: string): string {
  try {
    return decodeURIComponent(value);
  } catch {
    return value;
  }
}

/** Copies bytes into a fresh ArrayBuffer, which is what Response bodies accept. */
export const bodyOf = (bytes: Uint8Array): Uint8Array<ArrayBuffer> => new Uint8Array(bytes);

/** A file name with nothing but a small safe alphabet, for content-disposition. */
export const safeFileName = (name: string): string => name.replace(/[^a-zA-Z0-9._-]/g, "-").slice(0, 100) || "download";
