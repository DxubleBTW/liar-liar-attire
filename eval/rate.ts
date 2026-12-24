/** Rates with honest error bars for grouped pictures. */
import { seededRandom } from "@/core/image/raster";

export interface Rate { rate: number; low: number; high: number; hits: number; of: number }

/** Share with a 95 percent interval. Pictures of one scene resemble each other, so whole scenes are resampled. */
export function rate<T extends { scene: string }>(cases: readonly T[], hit: (s: T) => boolean): Rate {
  const scenes = [...Map.groupBy(cases, (c) => c.scene).values()].map((g) => ({ n: g.length, k: g.filter(hit).length }));
  const of = cases.length;
  const hits = scenes.reduce((s, g) => s + g.k, 0);
  if (of === 0) return { rate: 0, low: 0, high: 0, hits: 0, of: 0 };
  const random = seededRandom(2026);
  const draws = Array.from({ length: 2000 }, () => {
    let n = 0;
    let k = 0;
    for (let i = 0; i < scenes.length; i++) {
      const g = scenes[Math.floor(random() * scenes.length)]!;
      n += g.n;
      k += g.k;
    }
    return k / Math.max(1, n);
  }).sort((a, b) => a - b);
  // With no hits (or no misses) resampling shows no spread. The rule of three gives an honest bound, counted in scenes.
  const three = Math.min(1, 3 / scenes.length);
  return { rate: hits / of, low: hits === of ? 1 - three : draws[49]!, high: hits === 0 ? three : draws[1949]!, hits, of };
}

export const show = (r: Rate): string => (r.of ? `${(r.rate * 100).toFixed(1)}% (${r.hits}/${r.of}, 95% ${(r.low * 100).toFixed(0)}-${(r.high * 100).toFixed(0)})` : "none");
