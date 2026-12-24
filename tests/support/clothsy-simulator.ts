/**
 * A local stand-in for the Clothsy HTTP API. For tests only: nothing under src/ may import it.
 *
 * It cannot be mistaken for the real service. It listens on 127.0.0.1 only, accepts one fixed fake key,
 * puts "sim" in every id and marks every response with an X-Clothsy-Simulator header.
 * Its clock starts at Date.now() and only moves when a test calls advance(), so tests never sleep.
 */
import { createServer, type IncomingMessage, type ServerResponse } from "node:http";
import {
  CLOTHSY_ERRORS,
  CLOTHSY_LIMITS,
  CreateTryOnBodySchema,
  IDEMPOTENCY_KEY_PATTERN,
  type ClothsyErrorCode,
  type CreatedTryOn,
  type ReplayedTryOn,
  type TryOnStatusBody,
  type UploadResponse,
} from "@/server/clothsy/contract";

export const SIMULATOR_API_KEY = "clothsy_test_simulator_only";
export const SIMULATOR_HEADER = "x-clothsy-simulator";

export type ImageMime = "image/jpeg" | "image/png";

export interface ClothsyScenario {
  /** Credits left on the account. */
  credits: number;
  /** The poll that reaches this count finishes the try-on. */
  pollsUntilDone: number;
  /** Error codes returned, in order, by the next POST /tryons or /tryons/sync calls. */
  nextFailures: ClothsyErrorCode[];
  /** Error codes returned, in order, by the next POST /images calls. */
  uploadFailures: ClothsyErrorCode[];
  finishAs: "success" | "failed";
  /** Sent with a try-on that finishes as "failed". */
  failureMessage: string;
  /** Destroy the socket of the next start after the try-on is recorded and charged. */
  dropConnectionOnce: boolean;
  resultImage: { bytes: Uint8Array; mime: ImageMime };
  /** Serve result bytes that are not an image. */
  corruptResult: boolean;
  neverFinish: boolean;
}
export type ClothsySimulatorOptions = Partial<ClothsyScenario>;

/** `at` is the simulator clock in ms since the epoch. */
export type RecordedRequest = { method: string; path: string; idempotencyKey: string | null; at: number };

export interface ClothsySimulator {
  /** Ends in /api/v1, like the real base URL. */
  readonly baseUrl: string;
  readonly apiKey: string;
  readonly requests: readonly RecordedRequest[];
  readonly credits: number;
  /** How many try-ons were actually started. */
  readonly tryOnCount: number;
  setScenario(change: Partial<ClothsyScenario>): void;
  /** Move the simulator's clock forward. */
  advance(ms: number): void;
  close(): Promise<void>;
}

const PNG_1X1 = "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==";
/** A real 1x1 PNG. */
export const SAMPLE_PNG: Uint8Array<ArrayBuffer> = Uint8Array.from(Buffer.from(PNG_1X1, "base64"));
/** Starts and ends like a JPEG. The simulator only checks the first bytes. */
export const SAMPLE_JPEG: Uint8Array<ArrayBuffer> = Uint8Array.from([0xff, 0xd8, 0xff, 0xe0, 0, 0x10, 0x4a, 0x46, 0x49, 0x46, 0, 0xff, 0xd9]);
const CORRUPT_BYTES = new TextEncoder().encode("simulator: these bytes are not an image");

const API_PREFIX = "/api/v1";
const MINUTE = 60_000;
const HOUR = 3_600_000;
/** Room for multipart boundaries and headers around a 4 MB file. */
const MAX_UPLOAD_BODY = CLOTHSY_LIMITS.maxImageBytes + 64 * 1024;
const MAX_JSON_BODY = 64 * 1024;

/** The scenario at start time. Later setScenario() calls do not change a running try-on. */
type Plan = Pick<ClothsyScenario, "pollsUntilDone" | "finishAs" | "failureMessage" | "neverFinish" | "resultImage" | "corruptResult">;

interface SimTryOn {
  id: string;
  status: TryOnStatusBody["status"];
  polls: number;
  finishedAt: number | null;
  message: string | null;
  plan: Plan;
}

/** Sliding one-minute window on the simulator clock. Returns whole seconds to wait, or null when allowed. */
function rateLimiter(limit: number): (now: number) => number | null {
  const hits: number[] = [];
  return (now) => {
    while (hits.length > 0 && (hits[0] ?? now) <= now - MINUTE) hits.shift();
    const oldest = hits[0];
    if (hits.length >= limit && oldest !== undefined) return Math.max(1, Math.ceil((oldest + MINUTE - now) / 1000));
    hits.push(now);
    return null;
  };
}

function sniff(bytes: Uint8Array): ImageMime | null {
  if (bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) return "image/jpeg";
  if (bytes[0] === 0x89 && bytes[1] === 0x50 && bytes[2] === 0x4e && bytes[3] === 0x47) return "image/png";
  return null;
}

/** Reads the whole body but keeps at most `cap` + 1 bytes, so an oversized body is drained, not stored. */
function readBody(req: IncomingMessage, cap: number): Promise<{ bytes: Uint8Array<ArrayBuffer>; tooLarge: boolean }> {
  return new Promise((resolve, reject) => {
    const chunks: Buffer[] = [];
    let size = 0;
    req.on("data", (chunk: Buffer) => {
      size += chunk.length;
      if (size <= cap + 1) chunks.push(chunk);
    });
    req.on("end", () => resolve({ bytes: Uint8Array.from(Buffer.concat(chunks)), tooLarge: size > cap }));
    req.on("error", reject);
  });
}

function parseJson(bytes: Uint8Array): unknown {
  try {
    return JSON.parse(new TextDecoder().decode(bytes));
  } catch {
    return null;
  }
}

function sendJson(res: ServerResponse, status: number, body: unknown, headers: Record<string, string> = {}): void {
  res.writeHead(status, { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store", ...headers });
  res.end(JSON.stringify(body));
}

function sendError(res: ServerResponse, code: ClothsyErrorCode, headers: Record<string, string> = {}): void {
  const info = CLOTHSY_ERRORS[code];
  sendJson(res, info.status, { error: info.meaning, code }, headers);
}

/** Injected RATE_LIMITED failures need a Retry-After too; one second keeps SDK retries short. */
function sendInjected(res: ServerResponse, code: ClothsyErrorCode): void {
  sendError(res, code, code === "RATE_LIMITED" ? { "Retry-After": "1" } : {});
}

export async function startClothsySimulator(options: ClothsySimulatorOptions = {}): Promise<ClothsySimulator> {
  let clock = Date.now();
  const now = (): number => clock;
  let scenario: ClothsyScenario = {
    credits: 100,
    pollsUntilDone: 2,
    nextFailures: [],
    uploadFailures: [],
    finishAs: "success",
    failureMessage: "Simulator: the try-on could not be made from these photos.",
    dropConnectionOnce: false,
    resultImage: { bytes: SAMPLE_PNG, mime: "image/png" },
    corruptResult: false,
    neverFinish: false,
  };
  const setScenario = (change: Partial<ClothsyScenario>): void => {
    if (change.credits !== undefined && (!Number.isInteger(change.credits) || change.credits < 0)) {
      throw new RangeError("credits must be a whole number of 0 or more");
    }
    scenario = {
      ...scenario,
      ...change,
      nextFailures: [...(change.nextFailures ?? scenario.nextFailures)],
      uploadFailures: [...(change.uploadFailures ?? scenario.uploadFailures)],
    };
  };
  setScenario(options);

  const requests: RecordedRequest[] = [];
  const images = new Map<string, { expiresAt: number }>();
  const tryOns = new Map<string, SimTryOn>();
  const byKey = new Map<string, SimTryOn>();
  const limits = {
    starts: rateLimiter(CLOTHSY_LIMITS.startsPerMinute),
    uploads: rateLimiter(CLOTHSY_LIMITS.uploadsPerMinute),
    polls: rateLimiter(CLOTHSY_LIMITS.pollsPerMinute),
  };
  let nextId = 1;
  let origin = "";

  const extension = (t: SimTryOn): "png" | "jpg" => (t.plan.resultImage.mime === "image/png" ? "png" : "jpg");
  const statusBody = (t: SimTryOn): TryOnStatusBody => ({
    id: t.id,
    status: t.status,
    resultUrl: t.status === "success" ? `${origin}/results/${t.id}.${extension(t)}` : null,
    ...(t.message === null ? {} : { message: t.message }),
  });
  const pollUrl = (t: SimTryOn): string => `${API_PREFIX}/tryons/${t.id}`;

  const finish = (t: SimTryOn): void => {
    t.status = t.plan.finishAs;
    t.finishedAt = now();
    if (t.status === "failed") {
      t.message = t.plan.failureMessage;
      scenario.credits += 1; // failed try-ons are refunded
    }
  };

  const limited = (res: ServerResponse, check: (at: number) => number | null): boolean => {
    const wait = check(now());
    if (wait === null) return false;
    sendError(res, "RATE_LIMITED", { "Retry-After": String(wait) });
    return true;
  };

  async function upload(req: IncomingMessage, res: ServerResponse): Promise<void> {
    if (limited(res, limits.uploads)) return;
    const injected = scenario.uploadFailures.shift();
    if (injected !== undefined) return sendInjected(res, injected);
    const body = await readBody(req, MAX_UPLOAD_BODY);
    if (body.tooLarge) return sendError(res, "IMAGE_TOO_LARGE");
    let file: FormDataEntryValue | null;
    try {
      const form = await new Request("http://simulator.invalid/", {
        method: "POST",
        headers: { "content-type": req.headers["content-type"] ?? "" },
        body: body.bytes,
      }).formData();
      file = form.get("file");
    } catch {
      return sendError(res, "UNSUPPORTED_IMAGE");
    }
    if (!(file instanceof Blob)) return sendError(res, "UNSUPPORTED_IMAGE");
    if (file.size > CLOTHSY_LIMITS.maxImageBytes) return sendError(res, "IMAGE_TOO_LARGE");
    if (sniff(new Uint8Array(await file.slice(0, 8).arrayBuffer())) === null) return sendError(res, "UNSUPPORTED_IMAGE");
    const id = `img_sim_${nextId++}`;
    const expiresAt = now() + CLOTHSY_LIMITS.idHours * HOUR;
    images.set(id, { expiresAt });
    const reply: UploadResponse = { id, expiresAt: new Date(expiresAt).toISOString() };
    sendJson(res, 201, reply);
  }

  const imageUsable = (id: string | undefined): boolean => {
    if (id === undefined) return true;
    const image = images.get(id);
    return image !== undefined && now() < image.expiresAt;
  };

  async function start(req: IncomingMessage, res: ServerResponse, key: string | null, sync: boolean): Promise<void> {
    if (limited(res, limits.starts)) return;
    const injected = scenario.nextFailures.shift();
    if (injected !== undefined) return sendInjected(res, injected);
    if (key === null || !IDEMPOTENCY_KEY_PATTERN.test(key)) return sendError(res, "MISSING_IDEMPOTENCY_KEY");
    const body = await readBody(req, MAX_JSON_BODY);

    // A key seen before returns that try-on as it is now, whatever the body says. Nothing is charged.
    const existing = byKey.get(key);
    if (existing !== undefined) {
      const reply: ReplayedTryOn = { ...statusBody(existing), pollUrl: pollUrl(existing) };
      return sendJson(res, existing.status === "pending" ? 202 : 200, reply);
    }

    const raw = body.tooLarge ? null : parseJson(body.bytes);
    if (typeof raw === "object" && raw !== null && (!("consent" in raw) || raw.consent !== true)) {
      return sendError(res, "CONSENT_REQUIRED");
    }
    const parsed = CreateTryOnBodySchema.safeParse(raw);
    if (!parsed.success) {
      // The error table has no generic "bad request" code. Problems with an image id get INVALID_IMAGE_ID;
      // everything else (bad URLs, missing sources, long titles, broken JSON) gets INVALID_IMAGE_URL.
      const aboutId = parsed.error.issues.some((i) => i.path[0] === "personImageId" || i.path[0] === "garmentImageId");
      return sendError(res, aboutId ? "INVALID_IMAGE_ID" : "INVALID_IMAGE_URL");
    }
    if (!imageUsable(parsed.data.personImageId) || !imageUsable(parsed.data.garmentImageId)) {
      return sendError(res, "INVALID_IMAGE_ID");
    }
    if (scenario.credits <= 0) return sendError(res, "INSUFFICIENT_CREDITS");

    scenario.credits -= 1;
    const { pollsUntilDone, finishAs, failureMessage, neverFinish, resultImage, corruptResult } = scenario;
    const tryOn: SimTryOn = {
      id: `tryon_sim_${nextId++}`,
      status: "pending",
      polls: 0,
      finishedAt: null,
      message: null,
      plan: { pollsUntilDone, finishAs, failureMessage, neverFinish, resultImage, corruptResult },
    };
    tryOns.set(tryOn.id, tryOn);
    byKey.set(key, tryOn);

    if (scenario.dropConnectionOnce) {
      scenario.dropConnectionOnce = false;
      req.socket.destroy();
      return;
    }
    // The sync endpoint waits on the server; in the simulator that wait always ends in time unless neverFinish.
    if (sync) {
      if (!tryOn.plan.neverFinish) finish(tryOn);
      const reply: ReplayedTryOn = { ...statusBody(tryOn), pollUrl: pollUrl(tryOn) };
      return sendJson(res, tryOn.status === "pending" ? 202 : 200, reply);
    }
    const reply: CreatedTryOn = { id: tryOn.id, status: "pending", pollUrl: pollUrl(tryOn) };
    sendJson(res, 202, reply);
  }

  function poll(res: ServerResponse, id: string): void {
    if (limited(res, limits.polls)) return;
    const tryOn = tryOns.get(id);
    if (tryOn === undefined) return sendError(res, "NOT_FOUND");
    if (tryOn.status === "pending" && !tryOn.plan.neverFinish) {
      tryOn.polls += 1;
      if (tryOn.polls >= tryOn.plan.pollsUntilDone) finish(tryOn);
    }
    sendJson(res, 200, statusBody(tryOn));
  }

  function result(res: ServerResponse, id: string, ext: string): void {
    const tryOn = tryOns.get(id);
    const live =
      tryOn !== undefined &&
      tryOn.status === "success" &&
      tryOn.finishedAt !== null &&
      now() < tryOn.finishedAt + CLOTHSY_LIMITS.resultHours * HOUR &&
      extension(tryOn) === ext;
    if (!live) return sendError(res, "NOT_FOUND");
    const bytes = tryOn.plan.corruptResult ? CORRUPT_BYTES : tryOn.plan.resultImage.bytes;
    res.writeHead(200, { "Content-Type": tryOn.plan.resultImage.mime, "Content-Length": String(bytes.length) });
    res.end(bytes);
  }

  async function route(req: IncomingMessage, res: ServerResponse): Promise<void> {
    const path = new URL(req.url ?? "/", "http://simulator.invalid").pathname;
    const header = req.headers["idempotency-key"];
    const key = typeof header === "string" ? header : null;
    const method = req.method ?? "";
    requests.push({ method, path, idempotencyKey: key, at: now() });
    res.setHeader(SIMULATOR_HEADER, "true");

    /** Sends 405 and returns false when the method is wrong. */
    const allow = (expected: "GET" | "POST"): boolean => {
      if (method === expected) return true;
      sendError(res, "METHOD_NOT_ALLOWED", { Allow: expected });
      return false;
    };

    const resultMatch = /^\/results\/([A-Za-z0-9_-]+)\.(png|jpg)$/.exec(path);
    if (resultMatch !== null) {
      if (allow("GET")) result(res, resultMatch[1] ?? "", resultMatch[2] ?? "");
      return;
    }
    if (!path.startsWith(`${API_PREFIX}/`)) return sendError(res, "NOT_FOUND");
    if (req.headers.authorization !== `Bearer ${SIMULATOR_API_KEY}`) return sendError(res, "INVALID_API_KEY");

    const rest = path.slice(API_PREFIX.length);
    if (rest === "/images") return allow("POST") ? upload(req, res) : undefined;
    if (rest === "/tryons") return allow("POST") ? start(req, res, key, false) : undefined;
    if (rest === "/tryons/sync") return allow("POST") ? start(req, res, key, true) : undefined;
    if (rest === "/account") return allow("GET") ? sendJson(res, 200, { credits: scenario.credits }) : undefined;
    const pollMatch = /^\/tryons\/([^/]+)$/.exec(rest);
    if (pollMatch !== null) return allow("GET") ? poll(res, decodeURIComponent(pollMatch[1] ?? "")) : undefined;
    sendError(res, "NOT_FOUND");
  }

  const server = createServer((req, res) => {
    route(req, res).catch(() => (res.headersSent ? res.destroy() : sendError(res, "INTERNAL_ERROR")));
  });
  await new Promise<void>((resolve, reject) => {
    server.once("error", reject);
    server.listen(0, "127.0.0.1", () => resolve());
  });
  const address = server.address();
  if (address === null || typeof address === "string") throw new Error("Simulator did not get a TCP port.");
  origin = `http://127.0.0.1:${address.port}`;

  return {
    baseUrl: `${origin}${API_PREFIX}`,
    apiKey: SIMULATOR_API_KEY,
    requests,
    get credits() {
      return scenario.credits;
    },
    get tryOnCount() {
      return tryOns.size;
    },
    setScenario,
    advance(ms) {
      if (!Number.isFinite(ms) || ms < 0) throw new RangeError("advance() needs a finite number of 0 or more ms");
      clock += ms;
    },
    close: () =>
      new Promise<void>((resolve, reject) => {
        server.close((error) => (error ? reject(error) : resolve()));
        server.closeAllConnections();
      }),
  };
}
