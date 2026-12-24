/**
 * The composition root: one store, one engine, the live try-ons and the limits, built from options so tests can
 * make as many as they like. The app's own instance lives in app-instance.ts.
 */
import { Clothsy, DEFAULT_BASE_URL } from "clothsy-ai";
import { z } from "zod";
import { AuditSchema, type Audit } from "@/core/domain";
import { fibsFor, photoOf, seedOf } from "@/sample/scenario";
import sampleFirst from "@/sample/data/sample-first.json";
import sampleUpdate from "@/sample/data/sample-update.json";
import type { TryOnProvider } from "./contracts";
import { createEngine, type Engine } from "./engine";
import { createLedger } from "./ledger";
import { createLiveTries, createPrivateBlobs, type LiveTries } from "./live-tries";
import { createPhotoSource, type PhotoSource } from "./photos";
import { createLiveProvider } from "./providers/live";
import { createReplayProvider } from "./providers/replay";
import { createSimulatedProvider } from "./providers/simulated";
import { createDailyCap, createRateLimiter, type DailyCap, type RateLimiter } from "./rate-limit";
import type { Store } from "./store/memory-store";

export interface AppOptions {
  store: Store;
  env: Record<string, string | undefined>;
  now?: () => Date;
  /** Replaces the choice of engine per audit. For tests. */
  provider?: (audit: Audit) => TryOnProvider | null;
  /** Replaces the Clothsy provider. Still used only when the environment turns live try-ons on. */
  liveProvider?: TryOnProvider | null;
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
  /** Installation-wide live try-ons left today, without taking one. */
  liveLeftToday(): Promise<number>;
}

export interface App {
  readonly store: Store;
  readonly engine: Engine;
  readonly photos: PhotoSource;
  readonly tries: LiveTries;
  readonly limits: Limits;
  /** True when TRUST_PROXY is "yes": only then is x-forwarded-for used to tell clients apart. */
  readonly trustProxy: boolean;
  readonly now: () => Date;
  /** The read-only sample audits, or null for any other id. */
  sampleAudit(id: string): Audit | null;
}

export const SAMPLE_IDS = ["sample-first", "sample-update"] as const;
const SAMPLE_DATA: Record<(typeof SAMPLE_IDS)[number], unknown> = { "sample-first": sampleFirst, "sample-update": sampleUpdate };
const isSampleId = (id: string): id is (typeof SAMPLE_IDS)[number] => (SAMPLE_IDS as readonly string[]).includes(id);

const HOUR = 3_600_000;
const DAY = 24 * HOUR;
export const LIVE_DAILY_LIMIT = 10;
const LIVE_CAP_NAME = "live-tries";

/** The daily cap's own record, read without taking. See createDailyCap in rate-limit.ts. */
const CapRecordSchema = z.object({ day: z.string(), used: z.number().int().min(0) });

/** Whole number of credits, or null when the setting is missing or not a whole number. */
function budgetOf(raw: string | undefined): number | null {
  const text = raw?.trim() ?? "";
  return /^\d+$/.test(text) ? Number(text) : null;
}

export function createApp(options: AppOptions): App {
  const { store, env } = options;
  const now = options.now ?? (() => new Date());
  const clock = (): number => now().getTime();
  const photos = createPhotoSource({ uploads: null });
  const privateBlobs = createPrivateBlobs(store);

  const choose = (audit: Audit): TryOnProvider | null => {
    if (audit.mode === "simulated") {
      const scenario = audit.scenario ?? "first";
      return createSimulatedProvider({ plan: (r) => ({ lies: fibsFor(scenario, r.personId, r.garment), harmless: photoOf(r.personId), seed: seedOf(r.personId) }) });
    }
    // No replay pack ships yet, so every replay try reports that there is no saved result.
    if (audit.mode === "replay") return createReplayProvider({ blobs: store.blobs, find: async () => null });
    // Live audits start from the command line only, where the cost is shown and confirmed.
    return null;
  };

  const apiKey = env.CLOTHSY_API_KEY?.trim() ?? "";
  const budget = budgetOf(env.LIVE_CREDIT_BUDGET);
  // Fails closed: live stays off unless it is switched on, has a key and has a budget.
  const liveOn = env.LIVE_TRYON_ENABLED === "yes" && apiKey !== "" && budget !== null;
  const liveProvider = !liveOn
    ? null
    : options.liveProvider !== undefined
      ? options.liveProvider
      : createLiveProvider({
          client: new Clothsy({ apiKey }),
          ledger: createLedger(store.records, { budget: budget ?? 0, now }),
          // Results are stored by the provider itself, so they go through the private blob list.
          blobs: privateBlobs.blobs,
          resultHosts: [new URL(DEFAULT_BASE_URL).hostname],
          now,
        });

  const limits: Limits = {
    audits: createRateLimiter({ limit: 10, windowMs: HOUR, now: clock }),
    advance: createRateLimiter({ limit: 120, windowMs: 60_000, now: clock }),
    live: createRateLimiter({ limit: 3, windowMs: DAY, now: clock }),
    liveDaily: createDailyCap(store.records, { name: LIVE_CAP_NAME, limit: LIVE_DAILY_LIMIT, now }),
    async liveLeftToday() {
      const raw = await store.records.read("daily-caps", LIVE_CAP_NAME);
      if (raw === null) return LIVE_DAILY_LIMIT;
      const parsed = CapRecordSchema.safeParse(raw);
      // A damaged record lets nothing through, as createDailyCap does.
      if (!parsed.success) return 0;
      return parsed.data.day === now().toISOString().slice(0, 10) ? Math.max(0, LIVE_DAILY_LIMIT - parsed.data.used) : LIVE_DAILY_LIMIT;
    },
  };

  const samples = new Map<string, Audit>();
  return {
    store,
    engine: createEngine({ store, photos, provider: options.provider ?? choose, now }),
    photos,
    tries: createLiveTries({ store, provider: liveProvider, privateBlobs, now }),
    limits,
    trustProxy: env.TRUST_PROXY === "yes",
    now,
    sampleAudit(id) {
      if (!isSampleId(id)) return null;
      let audit = samples.get(id);
      if (!audit) {
        audit = AuditSchema.parse(SAMPLE_DATA[id]);
        samples.set(id, audit);
      }
      return audit;
    },
  };
}
