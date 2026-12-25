/**
 * The composition root: one store, one engine, the live try-ons and the limits, built from options so tests can
 * make as many as they like. The app's own instance lives in app-instance.ts.
 */
import { isIP } from "node:net";
import { DEFAULT_BASE_URL, type Clothsy } from "clothsy-ai";
import type { Audit } from "@/core/domain";
import { fibsFor, PHOTO, seedOf } from "@/sample/scenario";
import { builtIn } from "@/sample";
import { isJudgeCheck } from "@/shared/api";
import type { BlobStore, CreditPurpose, TryOnProvider } from "./contracts";
import { readAsset } from "./assets";
import { createEngine, type Engine } from "./engine";
import { createAuditKeys, type AuditKeys } from "./audit-keys";
import { createJudgeChecks, type JudgeChecks } from "./judge-checks";
import { createLedger } from "./ledger";
import { createLiveTries, createPrivateBlobs, type LiveTries } from "./live-tries";
import type { fetchImage } from "./net/safe-fetch";
import { createPhotoSource, type PhotoSource } from "./photos";
import { platform } from "./platform";
import { createClothsyClient, createLiveProvider } from "./providers/live";
import { createReplayPack, type ReplaySummary } from "./replay-pack";
import { createReplayProvider } from "./providers/replay";
import { createSimulatedProvider } from "./providers/simulated";
import { createDailyCap, createRateLimiter, type DailyCap, type RateLimiter } from "./rate-limit";
import type { Store } from "./store/memory-store";

/** How Clothsy is reached. Tests pass a client with a fake fetch and a fake download. */
export interface LiveWiring {
  makeClient(apiKey: string): Clothsy;
  resultHosts: readonly string[];
  fetchResult?: typeof fetchImage;
}

export const realWiring = (env: Record<string, string | undefined>): LiveWiring => ({
  makeClient: (apiKey) => createClothsyClient(apiKey),
  resultHosts: resultHostsOf(env.CLOTHSY_RESULT_HOSTS),
});

export interface AppOptions {
  store: Store;
  env: Record<string, string | undefined>;
  now?: () => Date;
  /** Replaces the choice of engine per audit. For tests. */
  provider?: (audit: Audit) => TryOnProvider | null;
  /** Replaces the Clothsy provider for shoppers. Still used only when the environment turns live try-ons on. */
  liveProvider?: TryOnProvider | null;
  /** Replaces the way to Clothsy. Still used only when the environment turns live try-ons on. */
  wiring?: LiveWiring;
  /** Replaces the host's way to finish a check with no page open. */
  finishLater?: (id: string) => Promise<void>;
  /** Where saved Clothsy results are read from. Defaults to assets/replay. */
  replayFolder?: string;
  /** Where live-check keeps photos of real people. Without it, the app has none. */
  ownPhotos?: string;
}

export interface Limits {
  /** New audits: 10 per client per hour. */
  readonly audits: RateLimiter;
  /** Advance calls: 120 per client per minute. */
  readonly advance: RateLimiter;
  /** Live try-ons: 3 per client per day. */
  readonly live: RateLimiter;
  /** Live try-ons: 10 per UTC day for the whole installation, kept in the store. */
  readonly liveDaily: DailyCap;
  /** Steps of a judge check: one in 2.5 seconds per check, so open pages do not use up the polls Clothsy allows a minute. */
  readonly judgeSteps: RateLimiter;
}

export interface App {
  readonly store: Store;
  readonly engine: Engine;
  readonly photos: PhotoSource;
  readonly tries: LiveTries;
  readonly judges: JudgeChecks;
  readonly limits: Limits;
  /** True when TRUST_PROXY is "yes": only then is x-forwarded-for used to tell clients apart. */
  readonly trustProxy: boolean;
  readonly now: () => Date;
  /** Decides who may change a check. Everyone with its address can read it. */
  readonly auditKeys: AuditKeys;
  /** Saved Clothsy results. summary() is null when there are none, and also when the pack cannot be read. */
  readonly replay: { summary(): Promise<ReplaySummary | null> };
  /** The read-only audits that ship with the app, or null for any other id. */
  sampleAudit(id: string): Audit | null;
  /** Asks the host to finish a judge's check with no page open. On a host that cannot, only the page moves it forward. */
  finishLater(id: string): Promise<void>;
}

const HOUR = 3_600_000;
const DAY = 24 * HOUR;
export const LIVE_DAILY_LIMIT = 10;
const LIVE_CAP_NAME = "live-tries";

const AUDIT_PURPOSE: CreditPurpose = "demo";

/** Whole number of credits, or null when the setting is missing or not a whole number. */
function budgetOf(raw: string | undefined): number | null {
  const text = raw?.trim() ?? "";
  return /^\d+$/.test(text) ? Number(text) : null;
}

/** One DNS label: letters, digits and inner hyphens, at most 63 characters. */
const LABEL = /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/;

/** A plain host name with at least one dot. No scheme, port, path, wildcard or IP address. */
function isHostName(value: string): boolean {
  const labels = value.split(".");
  return value.length <= 253 && labels.length >= 2 && labels.every((l) => LABEL.test(l)) && isIP(value) === 0 && !/^\d+$/.test(labels.at(-1) ?? "");
}

/**
 * The hosts result pictures may be downloaded from: the API's own host, plus CLOTHSY_RESULT_HOSTS (comma-separated
 * host names). Downloads always use https on the default port. Entries that are not host names are ignored with
 * one warning, which names the setting but never the values, because a mistyped entry can hold something private.
 */
export function resultHostsOf(raw: string | undefined, warn: (message: string) => void = console.warn): string[] {
  const hosts = new Set([new URL(DEFAULT_BASE_URL).hostname]);
  const entries = (raw ?? "").split(",").map((e) => e.trim().toLowerCase()).filter((e) => e !== "");
  const ignored = entries.filter((e) => !isHostName(e));
  for (const entry of entries) if (isHostName(entry)) hosts.add(entry);
  if (ignored.length > 0) {
    warn(`CLOTHSY_RESULT_HOSTS has ${ignored.length} ${ignored.length === 1 ? "entry" : "entries"} that ${ignored.length === 1 ? "is" : "are"} not a plain host name. Ignored.`);
  }
  return [...hosts];
}

export function createApp(options: AppOptions): App {
  const { store, env } = options;
  const now = options.now ?? (() => new Date());
  const clock = (): number => now().getTime();
  const photos = createPhotoSource({ uploads: null, ...(options.ownPhotos === undefined ? {} : { own: options.ownPhotos }) });
  const apiKey = env.CLOTHSY_API_KEY?.trim() ?? "";
  const budget = budgetOf(env.LIVE_CREDIT_BUDGET);
  // One ledger per store. With live off it is only read and discarded from, never reserved on, so a budget of 0 is safe.
  const ledger = createLedger(store.records, { budget: budget ?? 0, now });
  const privateBlobs = createPrivateBlobs(store, ledger);

  const replayPack = options.replayFolder === undefined ? createReplayPack("assets/replay", { read: (file) => readAsset(`replay/${file}`) }) : createReplayPack(options.replayFolder);
  const replayWarnings = new Set<string>();
  const replay = {
    async summary(): Promise<ReplaySummary | null> {
      try {
        return await replayPack.summary();
      } catch (error) {
        // A broken pack only takes the replay choice away. The same problem is logged once, not on every page view.
        const message = error instanceof Error ? error.message : String(error);
        if (!replayWarnings.has(message)) {
          replayWarnings.add(message);
          console.warn(`Saved Clothsy results are not offered: ${message}`);
        }
        return null;
      }
    },
  };

  const choose = (audit: Audit): TryOnProvider | null => {
    if (audit.mode === "simulated") {
      const scenario = audit.scenario ?? "first";
      return createSimulatedProvider({ plan: (r) => ({ lies: fibsFor(scenario, r.personId, r.garment), harmless: PHOTO, seed: seedOf(r.personId) }) });
    }
    // Real results saved in assets/replay. A pair that was never saved fails and says so.
    if (audit.mode === "replay") return createReplayProvider(replayPack);
    // Other live audits start from the command line only, where the cost is shown and confirmed.
    return isJudgeCheck(audit.id) ? judgeProvider : null;
  };

  // Fails closed: nothing is paid for unless live try-ons are switched on, have a key and have a budget.
  const paid = env.LIVE_TRYON_ENABLED === "yes" && apiKey !== "" && budget !== null;
  const judges = createJudgeChecks({ paid, code: env.LIVE_CHECK_CODE, records: store.records, ledger, photos, purpose: AUDIT_PURPOSE, now });
  // Shoppers send their own photo. A store that forgets by itself would also forget which pictures are private.
  const shoppersOn = paid && store.keepsForHours === undefined;
  const wiring = shoppersOn || judges.offered ? (options.wiring ?? realWiring(env)) : null;
  const connect = (blobs: BlobStore): TryOnProvider | null =>
    wiring && createLiveProvider({ client: wiring.makeClient(apiKey), ledger, blobs, resultHosts: wiring.resultHosts, now, ...(wiring.fetchResult ? { fetchResult: wiring.fetchResult } : {}) });
  const judgeProvider = judges.offered ? connect(store.blobs) : null;
  // Results are stored by the provider itself, so a shopper's go through the private blob list.
  const liveProvider = !shoppersOn ? null : options.liveProvider !== undefined ? options.liveProvider : connect(privateBlobs.blobs);

  const limits: Limits = {
    audits: createRateLimiter({ limit: 10, windowMs: HOUR, now: clock }),
    advance: createRateLimiter({ limit: 120, windowMs: 60_000, now: clock }),
    live: createRateLimiter({ limit: 3, windowMs: DAY, now: clock }),
    liveDaily: createDailyCap(store.records, { name: LIVE_CAP_NAME, limit: LIVE_DAILY_LIMIT, now }),
    judgeSteps: createRateLimiter({ limit: 1, windowMs: 2_500, now: clock }),
  };

  return {
    store,
    engine: createEngine({ store, photos, provider: options.provider ?? choose, purpose: AUDIT_PURPOSE, now }),
    photos,
    tries: createLiveTries({ store, provider: liveProvider, privateBlobs, now }),
    judges,
    limits,
    trustProxy: env.TRUST_PROXY === "yes",
    now,
    auditKeys: createAuditKeys(store.records),
    replay,
    sampleAudit: builtIn,
    finishLater: options.finishLater ?? (async (id) => platform()?.finishLater(id)),
  };
}
