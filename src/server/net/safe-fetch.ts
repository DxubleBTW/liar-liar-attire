/**
 * Downloads one image from an allow-listed https host without letting the URL, DNS or the remote
 * server steer us elsewhere: no redirects, no private addresses, a byte cap and one overall deadline.
 * Error messages name the host only, never the path or query string (result links carry signatures).
 */
import { lookup as dnsLookup } from "node:dns/promises";
import { request as httpRequest, type IncomingMessage } from "node:http";
import { request as httpsRequest, type RequestOptions } from "node:https";
import { isIP, type LookupFunction } from "node:net";
import { isPublicAddress } from "@/server/net/addresses";
import { platform } from "@/server/platform";

export const DEFAULT_MAX_BYTES = 12 * 1024 * 1024;
export const DEFAULT_TIMEOUT_MS = 15_000;

export type FetchProblemCode =
  | "bad-url"
  | "host-not-allowed"
  | "private-address"
  | "redirect"
  | "http-status"
  | "too-large"
  | "timeout"
  | "network";

export class FetchProblem extends Error {
  readonly code: FetchProblemCode;
  /** The HTTP status for "redirect" and "http-status". 404 and 410 mean a result link has expired. */
  readonly status?: number;

  constructor(code: FetchProblemCode, message: string, options: { status?: number; cause?: unknown } = {}) {
    super(message, options.cause === undefined ? undefined : { cause: options.cause });
    this.name = "FetchProblem";
    this.code = code;
    if (options.status !== undefined) this.status = options.status;
  }
}

export interface FetchImageOptions {
  /** Exact, lower-case host names. No wildcards and no suffix matching. */
  allowHosts: readonly string[];
  maxBytes?: number;
  timeoutMs?: number;
  /** Also allows http://127.0.0.1:<port>, for tests against a local server. Nothing else changes. */
  allowInsecureForTests?: boolean;
}

/** Turns a host name into IP addresses. Replaceable so tests never touch real DNS. */
export type Resolver = (hostname: string) => Promise<readonly string[]>;

const systemResolver: Resolver = async (hostname) => (await dnsLookup(hostname, { all: true })).map((found) => found.address);

interface Target {
  href: string;
  secure: boolean;
  /** Host as written in the URL, already lower-cased by URL parsing. Safe to show. */
  host: string;
  /** Host without IPv6 brackets, for DNS and connecting. */
  connectHost: string;
  port: number;
  path: string;
  /** True only for the http://127.0.0.1:<port> test relaxation. */
  loopbackTest: boolean;
}

function parseTarget(raw: string, options: FetchImageOptions): Target {
  let url: URL;
  try {
    url = new URL(raw);
  } catch {
    throw new FetchProblem("bad-url", "The image address is not a valid URL.");
  }
  if (url.username !== "" || url.password !== "") {
    throw new FetchProblem("bad-url", "The image address must not contain a user name or password.");
  }
  const loopbackTest = options.allowInsecureForTests === true && url.protocol === "http:";
  if (loopbackTest) {
    if (url.hostname !== "127.0.0.1" || url.port === "") {
      throw new FetchProblem("bad-url", "Test mode allows plain http only to http://127.0.0.1:<port>.");
    }
  } else if (url.protocol !== "https:") {
    throw new FetchProblem("bad-url", "The image address must use https.");
  } else if (url.port !== "") {
    throw new FetchProblem("bad-url", "The image address must use the default https port.");
  }
  const host = url.hostname;
  if (host === "" || host.endsWith(".") || !options.allowHosts.includes(host)) {
    throw new FetchProblem("host-not-allowed", `Downloading images from ${host || "this address"} is not allowed.`);
  }
  return {
    href: url.href,
    secure: !loopbackTest,
    host,
    connectHost: host.startsWith("[") && host.endsWith("]") ? host.slice(1, -1) : host,
    port: url.port === "" ? 443 : Number(url.port),
    path: `${url.pathname}${url.search}`,
    loopbackTest,
  };
}

/** The one address we will connect to. Every address in the answer must be public. */
async function pickAddress(target: Target, resolve: Resolver): Promise<string> {
  if (target.loopbackTest) return "127.0.0.1";
  let addresses: readonly string[];
  if (isIP(target.connectHost) !== 0) {
    addresses = [target.connectHost];
  } else {
    try {
      addresses = await resolve(target.connectHost);
    } catch (error) {
      throw new FetchProblem("network", `Could not look up ${target.host}.`, { cause: error });
    }
  }
  const first = addresses[0];
  if (first === undefined) throw new FetchProblem("network", `${target.host} has no addresses.`);
  if (!addresses.every(isPublicAddress)) {
    throw new FetchProblem("private-address", `${target.host} points to a private or reserved network address.`);
  }
  return first;
}

/** A DNS lookup that always answers with the address we already checked. */
function pinnedLookup(address: string): LookupFunction {
  const family = isIP(address);
  return (_hostname, options, callback) => {
    if (options.all) callback(null, [{ address, family }]);
    else callback(null, address, family);
  };
}

const HEADERS = { accept: "image/png, image/jpeg", "accept-encoding": "identity", "user-agent": "node" } as const;

/** One answer, however it was fetched. */
interface Answer {
  status: number;
  length: string | null | undefined;
  body: AsyncIterable<unknown>;
  stop(): void;
  /** False when the connection ended before the body did. */
  whole(): boolean;
}

function send(target: Target, address: string, signal: AbortSignal): Promise<Answer> {
  const options: RequestOptions = {
    hostname: target.connectHost,
    port: target.port,
    path: target.path,
    method: "GET",
    headers: HEADERS,
    lookup: pinnedLookup(address),
    agent: false,
    signal,
  };
  return new Promise((resolve, reject) => {
    const answered = (res: IncomingMessage): void =>
      resolve({ status: res.statusCode ?? 0, length: res.headers["content-length"], body: res, stop: () => void res.destroy(), whole: () => res.complete });
    const req = target.secure ? httpsRequest(options, answered) : httpRequest(options, answered);
    req.on("error", (error) => reject(unreachable(target, error)));
    req.end();
  });
}

const unreachable = (target: Target, cause: unknown): FetchProblem => new FetchProblem("network", `Could not download the image from ${target.host}.`, { cause });

/**
 * For Cloudflare, which has no DNS or sockets of its own. There the runtime keeps fetch away from private addresses
 * (global_fetch_strictly_public in wrangler.jsonc).
 */
async function sendWithFetch(target: Target, signal: AbortSignal): Promise<Answer> {
  let res: Response;
  try {
    res = await fetch(target.href, { headers: HEADERS, redirect: "manual", signal });
  } catch (error) {
    throw unreachable(target, error);
  }
  const reader = res.body?.getReader();
  // A body that is cut off throws while it is read.
  async function* chunks(): AsyncGenerator<Uint8Array> {
    for (let next = await reader?.read(); next && !next.done; next = await reader?.read()) yield next.value;
  }
  return { status: res.status, length: res.headers.get("content-length"), body: chunks(), stop: () => void reader?.cancel().catch(() => undefined), whole: () => true };
}

async function readBody(res: Answer, target: Target, maxBytes: number): Promise<Uint8Array> {
  const { status } = res;
  const tooLarge = (): FetchProblem =>
    new FetchProblem("too-large", `The image from ${target.host} is larger than ${maxBytes} bytes.`);
  if (status >= 300 && status < 400) {
    res.stop();
    throw new FetchProblem("redirect", `${target.host} answered with a redirect (HTTP ${status}), which is not followed.`, { status });
  }
  if (status !== 200) {
    res.stop();
    throw new FetchProblem("http-status", `Image download from ${target.host} failed with HTTP ${status}.`, { status });
  }
  if (Number(res.length ?? 0) > maxBytes) {
    res.stop();
    throw tooLarge();
  }
  const chunks: Uint8Array[] = [];
  let total = 0;
  try {
    for await (const chunk of res.body) {
      if (!(chunk instanceof Uint8Array)) throw new TypeError("Response body chunk is not bytes.");
      total += chunk.length;
      // Counted on bytes actually received, so a missing or false Content-Length cannot get past it.
      if (total > maxBytes) throw tooLarge();
      chunks.push(chunk);
    }
  } catch (error) {
    res.stop();
    if (error instanceof FetchProblem) throw error;
    throw new FetchProblem("network", `The download from ${target.host} was cut off.`, { cause: error });
  }
  if (!res.whole()) throw new FetchProblem("network", `The download from ${target.host} was cut off.`);
  const bytes = new Uint8Array(total);
  let offset = 0;
  for (const chunk of chunks) {
    bytes.set(chunk, offset);
    offset += chunk.length;
  }
  return bytes;
}

/**
 * Downloads an image. The last parameter replaces DNS, for tests.
 * Throws FetchProblem for every failure; a 404 or 410 has code "http-status" with that status.
 */
export async function fetchImage(url: string, options: FetchImageOptions, resolve: Resolver = systemResolver): Promise<Uint8Array> {
  const maxBytes = options.maxBytes ?? DEFAULT_MAX_BYTES;
  const timeoutMs = options.timeoutMs ?? DEFAULT_TIMEOUT_MS;
  if (!Number.isSafeInteger(maxBytes) || maxBytes < 1) throw new RangeError("maxBytes must be a positive integer.");
  if (!Number.isFinite(timeoutMs) || timeoutMs <= 0) throw new RangeError("timeoutMs must be a positive number.");
  const target = parseTarget(url, options);

  const controller = new AbortController();
  let timer: ReturnType<typeof setTimeout> | undefined;
  const deadline = new Promise<never>((_resolve, reject) => {
    timer = setTimeout(() => {
      const problem = new FetchProblem("timeout", `The image download from ${target.host} took longer than ${timeoutMs} ms.`);
      reject(problem);
      controller.abort(problem);
    }, timeoutMs);
  });
  const work = (async () => {
    if (platform() && (isIP(target.connectHost) === 0 || target.loopbackTest)) return readBody(await sendWithFetch(target, controller.signal), target, maxBytes);
    const address = await pickAddress(target, resolve);
    controller.signal.throwIfAborted();
    return readBody(await send(target, address, controller.signal), target, maxBytes);
  })();
  try {
    return await Promise.race([work, deadline]);
  } finally {
    clearTimeout(timer);
    controller.abort();
  }
}
