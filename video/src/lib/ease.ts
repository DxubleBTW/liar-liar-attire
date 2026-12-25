/** Movement as plain functions of time, so any frame can be drawn on its own. */
export const clamp = (v: number, low = 0, high = 1) => Math.min(high, Math.max(low, v));
export const mix = (a: number, b: number, t: number) => a + (b - a) * t;
export const smooth = (t: number) => ((t = clamp(t)), t * t * t * (t * (t * 6 - 15) + 10));
/** From 0 to 1 between two moments, slow at both ends. */
export const go = (t: number, from: number, long: number) => smooth((t - from) / long);
/** Quick at first, then it settles. For things that arrive. */
export const arrive = (t: number, from: number, long: number) => 1 - (1 - clamp((t - from) / long)) ** 4;
/** Slow at first, then quick. For things that leave. */
export const leave = (t: number, from: number, long: number) => clamp((t - from) / long) ** 3;
/** 0 before `from`, then a spring that swings a little past 1. `speed` is swings for each second. */
export function spring(t: number, from = 0, speed = 1.7, damp = 0.45): number {
  const s = t - from;
  if (s <= 0) return 0;
  const w = speed * Math.PI * 2, d = w * Math.sqrt(1 - damp * damp);
  return 1 - Math.exp(-damp * w * s) * (Math.cos(d * s) + ((damp * w) / d) * Math.sin(d * s));
}
/** A swing that dies out. */
export const sway = (t: number, from: number, size: number, speed = 1.1, fade = 1.1) => (t < from ? 0 : Math.sin((t - from) * speed * Math.PI * 2) * size * Math.exp(-(t - from) * fade));
/** The same numbers for every frame and every browser tab. */
export function random(seed: number) {
  return () => {
    seed |= 0; seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
/** A value that moves from stop to stop. Each stop says when it starts, how long it takes and where it goes. */
export type Stop<T> = readonly [at: number, long: number, to: T];
export function along<T extends Record<string, number>>(t: number, stops: readonly Stop<Partial<T>>[]): T {
  let now = { ...stops[0]![2] } as Record<string, number>;
  for (const [at, long, to] of stops.slice(1)) {
    if (t <= at) break;
    const f = long ? smooth((t - at) / long) : 1;
    now = { ...now };
    for (const [k, v] of Object.entries(to)) now[k] = mix(now[k]!, v as number, f);
  }
  return now as T;
}
