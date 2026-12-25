/**
 * Fakes for the command-line tests: a Clothsy API that lives inside this process (no socket, no network),
 * a terminal that records lines and answers questions, and a clock that only moves when sleep() is called.
 */
import { mkdtemp, rm } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { Clothsy } from "clothsy-ai";
import sharp from "sharp";
import type { ToolDeps } from "@/cli/live-session";
import type { Clock, Terminal } from "@/cli/terminal";
import type { LiveWiring } from "@/server/app";

export const FAKE_KEY = "clothsy_live_FAKE_9f3c2a7d1e5b4c6a";
const BASE = "https://clothsy.fake.invalid/api/v1";
const RESULT_HOST = "results.fake.invalid";

export interface FakeClothsy {
  wiring: LiveWiring;
  /** Try-ons actually started, which is what Clothsy charges for. */
  charged: number;
  /** Every POST /tryons, including repeats of a key already seen. */
  createCalls: number;
  /** Clock time of every poll. */
  readonly pollTimes: number[];
  /** Result bytes by try-on id, exactly as served. */
  readonly results: Map<string, Uint8Array>;
  /** When set, POST /tryons answers with this HTTP status and puts the text in the error body. */
  failCreates: { status: number; text: string } | null;
  /** When set, every poll throws an error with this text, as a broken connection would. */
  failPolls: string | null;
  pollsUntilDone: number;
}

const jsonReply = (status: number, body: unknown): Response => new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });

/** A small distinct JPEG per try-on, so every result has its own hash. */
async function resultImage(n: number): Promise<Uint8Array> {
  const background = { r: (n * 53) % 256, g: (n * 97) % 256, b: (n * 151) % 256 };
  return new Uint8Array(await sharp({ create: { width: 256, height: 384, channels: 3, background } }).jpeg().toBuffer());
}

export function fakeClothsy(clock: { now(): Date }): FakeClothsy {
  let next = 1;
  const byKey = new Map<string, string>();
  const tries = new Map<string, { polls: number }>();
  const state: Omit<FakeClothsy, "wiring"> = {
    charged: 0,
    createCalls: 0,
    pollTimes: [],
    results: new Map(),
    failCreates: null,
    failPolls: null,
    pollsUntilDone: 2,
  };

  const fetch = async (input: string | URL | Request, init?: RequestInit): Promise<Response> => {
    const url = new URL(input instanceof Request ? input.url : String(input));
    const headers = new Headers(init?.headers);
    const method = init?.method ?? "GET";
    if (headers.get("authorization") !== `Bearer ${FAKE_KEY}`) return jsonReply(401, { error: "bad key", code: "INVALID_API_KEY" });
    const route = url.pathname.replace("/api/v1", "");
    if (method === "POST" && route === "/images") {
      return jsonReply(201, { id: `img_fake_${next++}`, expiresAt: new Date(clock.now().getTime() + 86_400_000).toISOString() });
    }
    if (method === "POST" && route === "/tryons") {
      state.createCalls++;
      if (state.failCreates) return jsonReply(state.failCreates.status, { error: state.failCreates.text, code: "INTERNAL_ERROR" });
      const key = headers.get("idempotency-key") ?? "";
      const known = byKey.get(key);
      if (known) return jsonReply(202, { id: known, status: "pending", resultUrl: null, pollUrl: `/api/v1/tryons/${known}` });
      const id = `tryon_fake_${next++}`;
      byKey.set(key, id);
      tries.set(id, { polls: 0 });
      state.results.set(id, await resultImage(next));
      state.charged++;
      return jsonReply(202, { id, status: "pending", pollUrl: `/api/v1/tryons/${id}` });
    }
    const poll = /^\/tryons\/([^/]+)$/.exec(route);
    if (method === "GET" && poll?.[1]) {
      if (state.failPolls) throw new Error(state.failPolls);
      state.pollTimes.push(clock.now().getTime());
      const id = decodeURIComponent(poll[1]);
      const found = tries.get(id);
      if (!found) return jsonReply(404, { error: "not found", code: "NOT_FOUND" });
      found.polls++;
      const done = found.polls >= state.pollsUntilDone;
      return jsonReply(200, { id, status: done ? "success" : "pending", resultUrl: done ? `https://${RESULT_HOST}/${id}.jpg` : null });
    }
    return jsonReply(404, { error: "not found", code: "NOT_FOUND" });
  };

  const wiring: LiveWiring = {
    makeClient: (apiKey) => new Clothsy({ apiKey, baseUrl: BASE, fetch, maxRetries: 0 }),
    resultHosts: [RESULT_HOST],
    fetchResult: async (url) => {
      const id = /\/([^/]+)\.jpg$/.exec(new URL(url).pathname)?.[1] ?? "";
      const bytes = state.results.get(id);
      if (!bytes) throw new Error("no such result");
      return Uint8Array.from(bytes);
    },
  };

  return Object.assign(state, { wiring });
}

export interface FakeClock extends Clock {
  at: number;
  sleeps: number;
  /** Called before each sleep. Throwing from here is how a test crashes a run in the middle. */
  beforeSleep: ((count: number) => void) | null;
}

export function fakeClock(start = Date.UTC(2026, 11, 24, 15, 0, 0)): FakeClock {
  const clock: FakeClock = {
    at: start,
    sleeps: 0,
    beforeSleep: null,
    now: () => new Date(clock.at),
    async sleep(ms) {
      clock.sleeps++;
      clock.beforeSleep?.(clock.sleeps);
      clock.at += ms;
    },
  };
  return clock;
}

export interface FakeTerminal extends Terminal {
  lines: string[];
  errors: string[];
  questions: string[];
  answers: string[];
  /** Called with every line written. Throwing from here crashes the run at that line. */
  onLine: ((line: string) => void) | null;
  readonly text: string;
}

export function fakeTerminal(options: { interactive?: boolean; answers?: string[] } = {}): FakeTerminal {
  const term: FakeTerminal = {
    lines: [],
    errors: [],
    questions: [],
    answers: [...(options.answers ?? [])],
    onLine: null,
    interactive: options.interactive ?? true,
    out(line) {
      term.onLine?.(line);
      term.lines.push(line);
    },
    err(line) {
      term.errors.push(line);
    },
    async ask(question) {
      term.questions.push(question);
      return term.answers.shift() ?? "";
    },
    get text() {
      return [...term.lines, ...term.errors, ...term.questions].join("\n");
    },
  };
  return term;
}

export async function tempDir(): Promise<{ dir: string; remove(): Promise<void> }> {
  const dir = await mkdtemp(path.join(os.tmpdir(), "lla-cli-"));
  return { dir, remove: () => rm(dir, { recursive: true, force: true }) };
}

/** Settings for a run that has everything it needs. Tests remove what they want to see refused. */
export function readyEnv(dataDir: string, change: Record<string, string | undefined> = {}): Record<string, string | undefined> {
  return { CLOTHSY_API_KEY: FAKE_KEY, LIVE_TRYON_ENABLED: "yes", LIVE_CREDIT_BUDGET: "100", DATA_DIR: dataDir, ...change };
}

export function toolDeps(input: { terminal: Terminal; clock: Clock; env: Record<string, string | undefined>; fake: FakeClothsy }): ToolDeps {
  return { terminal: input.terminal, clock: input.clock, env: input.env, cwd: process.cwd(), wiring: input.fake.wiring };
}


/** The most polls in any 60-second window that starts at a poll. Clothsy counts polls per minute for the whole account. */
export function busiestMinute(times: readonly number[]): number {
  return Math.max(0, ...times.map((start) => times.filter((t) => t >= start && t < start + 60_000).length));
}
