/**
 * Two kinds of limit. createRateLimiter is a per-key sliding window held in memory, for slowing
 * one visitor down. createDailyCap is a persisted count per UTC day, for capping spend across the site.
 */
import { z } from "zod";
import type { RecordStore } from "@/server/contracts";
import { isName } from "@/server/store/memory-store";

/** Most keys a rate limiter remembers. Past this the key used least recently is forgotten. */
export const MAX_KEYS = 10_000;

export type RateTake = { ok: true; left: number } | { ok: false; retryAfterSeconds: number };

export interface RateLimiter {
  take(key: string): RateTake;
  /** Keys currently remembered. */
  size(): number;
}

export function createRateLimiter(options: { limit: number; windowMs: number; now?: () => number }): RateLimiter {
  const { limit, windowMs, now = Date.now } = options;
  if (!Number.isInteger(limit) || limit < 1) throw new RangeError("limit must be a whole number of at least 1.");
  if (!Number.isFinite(windowMs) || windowMs <= 0) throw new RangeError("windowMs must be a positive number.");

  // Times of accepted takes per key, oldest first. Map order is the order of each key's newest take,
  // so idle keys collect at the front and can be swept from there.
  const hits = new Map<string, number[]>();

  const sweep = (cutoff: number): void => {
    for (const [key, times] of hits) {
      const newest = times[times.length - 1];
      if (newest !== undefined && newest > cutoff) break;
      hits.delete(key);
    }
  };

  return {
    take(key) {
      const t = now();
      const cutoff = t - windowMs;
      sweep(cutoff);
      const times = hits.get(key) ?? [];
      const firstLive = times.findIndex((time) => time > cutoff);
      times.splice(0, firstLive === -1 ? times.length : firstLive);

      if (times.length >= limit) {
        const oldest = times[0] ?? t;
        return { ok: false, retryAfterSeconds: Math.max(1, Math.ceil((oldest + windowMs - t) / 1000)) };
      }
      times.push(t);
      hits.delete(key);
      hits.set(key, times);
      while (hits.size > MAX_KEYS) {
        const oldestKey = hits.keys().next().value;
        if (oldestKey === undefined) break;
        hits.delete(oldestKey);
      }
      return { ok: true, left: limit - times.length };
    },
    size: () => hits.size,
  };
}

const COLLECTION = "daily-caps";
const CapRecordSchema = z.object({
  day: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  used: z.number().int().min(0),
});
type CapRecord = z.infer<typeof CapRecordSchema>;

export interface DailyCap {
  /** Takes one, or several together. Never a part of them. */
  take(count?: number): Promise<{ ok: boolean; left: number; day: string }>;
  /** What is left today, without taking any. A damaged record leaves nothing. */
  left(): Promise<number>;
  /** Only return a confirmed uncharged take to its original UTC day. */
  giveBack(day: string): Promise<void>;
}

/** A count per UTC day, stored in records under daily-caps/<name>. All changes go through records.update(). */
export function createDailyCap(records: RecordStore, options: { name: string; limit: number; now?: () => Date }): DailyCap {
  const { name, limit, now = () => new Date() } = options;
  if (!isName(name)) throw new RangeError(`Invalid daily cap name ${JSON.stringify(name)}.`);
  if (!Number.isInteger(limit) || limit < 0) throw new RangeError("limit must be a whole number of at least 0.");

  const today = (): string => now().toISOString().slice(0, 10);
  const current = (value: unknown, day: string): CapRecord => {
    if (value === null) return { day, used: 0 };
    const parsed = CapRecordSchema.safeParse(value);
    // Refuse rather than reset: a silent reset would hand out a fresh day's allowance.
    if (!parsed.success) throw new Error(`Daily cap record ${COLLECTION}/${name} is damaged.`);
    return parsed.data.day === day ? parsed.data : { day, used: 0 };
  };

  return {
    async take(count = 1) {
      let granted = false;
      const next = await records.update(COLLECTION, name, (value): CapRecord => {
        const state = current(value, today());
        granted = state.used + count <= limit;
        return granted ? { ...state, used: state.used + count } : state;
      });
      return { ok: granted, left: Math.max(0, limit - next.used), day: next.day };
    },
    async left() {
      try {
        return Math.max(0, limit - current(await records.read(COLLECTION, name), today()).used);
      } catch {
        return 0;
      }
    },
    async giveBack(day) {
      await records.update(COLLECTION, name, (value): CapRecord => {
        const state = current(value, today());
        if (state.day !== day) return state;
        return { day, used: Math.max(0, state.used - 1) };
      });
    },
  };
}
