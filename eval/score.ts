/**
 * Scores the detector on the held-out pictures, which come from a second generator written without
 * sight of the detector or of the simulator used to build it. Every picture is simulated: these numbers
 * describe our checker, not Clothsy.
 *
 * Usage: node --import tsx eval/score.ts [seed] [scenes] [--json file]
 */
import { writeFileSync } from "node:fs";
import type { Outcome, Reading } from "@/core/domain";
import { SHIRT_CHECKS } from "@/core/domain";
import { readTestShirt } from "@/core/detector/read-shirt";
import { THRESHOLDS_VERSION } from "@/core/detector/thresholds";
import { seededRandom } from "@/core/image/raster";
import { createDesign } from "@/core/shirt/design";
import { heldOutCases, type HeldOutCase } from "./heldout/generate";

export type CheckName = (typeof SHIRT_CHECKS)[number];
type TruthTable = Record<CheckName, "ok" | "changed" | "ambiguous">;

/**
 * The generator's labels, translated to what our checks claim to measure. Nothing here changes whether a picture
 * counts as a fib. It only files each fib under the check that should name it:
 * - Its "print" label counts every displacement, including narrowing, swaps and shifted rows. Ours means warping.
 * - Its "marks" label also fires for color shifts, which we report under color.
 * - Its "hem" label measures length in the world. When the whole print is squashed with the shirt, one picture can
 *   only show that as a proportion change, which we report under width. A shrunken print on an unchanged shirt really
 *   does leave the hem too far from the last square, so those pictures are not scored for hem either way.
 * - A single garbled number is reported under numbers.
 */
function filed(c: HeldOutCase): TruthTable {
  const has = (re: RegExp): boolean => c.fibs.some((f) => re.test(f.kind));
  const t = c.truth;
  const warped = has(/warp/);
  const lines = has(/blank|drop|duplicate|melt|merge|cut/);
  const recolored = has(/ink|desaturate/);
  return {
    ...t,
    print: t.print === "changed" && !warped ? "ambiguous" : t.print,
    marks: t.marks === "changed" && !lines && (recolored || has(/garble/)) ? "ambiguous" : t.marks,
    hem: (t.hem === "changed" && !has(/cut|extend/)) || has(/short-print|rescale/) ? "ambiguous" : t.hem,
    numbers: has(/garble/) ? (t.marks === "changed" ? "changed" : "ambiguous") : has(/mirror|melt|merge|narrow|short|rescale|warp|cut|ink|desaturate/) ? "ambiguous" : t.marks === "ambiguous" ? "ambiguous" : "ok",
  };
}

export interface Scored {
  id: string;
  scene: string;
  design: string;
  fibs: HeldOutCase["fibs"];
  harmless: string[];
  truth: TruthTable;
  /** The generator says at least one visible, clear-cut change is in the picture. */
  fibbed: boolean;
  said: Record<CheckName, Outcome>;
  measured: Record<CheckName, number | null>;
  ms: number;
}

export function scoreCase(c: HeldOutCase): Scored & { reading: Reading } {
  const reading = readTestShirt(c.image, createDesign(c.designId));
  const pick = <T>(get: (f: Reading["findings"][number]) => T): Record<CheckName, T> =>
    Object.fromEntries(SHIRT_CHECKS.map((k) => [k, get(reading.findings.find((f) => f.check === k)!)])) as Record<CheckName, T>;
  return {
    id: c.id, scene: c.scene, design: c.designId, fibs: c.fibs, harmless: c.harmless, truth: filed(c), fibbed: Object.values(c.truth).includes("changed"),
    said: pick((f) => f.outcome), measured: pick((f) => f.measured), ms: reading.measuredInMs, reading,
  };
}

/** What the shop would see for one picture. */
export type Whole = "caught" | "by-hand" | "passed";
export const whole = (s: Scored): Whole => {
  const said = Object.values(s.said);
  return said.includes("changed") ? "caught" : said.includes("unchecked") ? "by-hand" : "passed";
};

export interface Rate { rate: number; low: number; high: number; hits: number; of: number }

/** Share with a 95 percent interval. Pictures of one scene resemble each other, so whole scenes are resampled. */
export function rate(cases: readonly Scored[], hit: (s: Scored) => boolean): Rate {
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

const show = (r: Rate): string => (r.of ? `${(r.rate * 100).toFixed(1)}% (${r.hits}/${r.of}, 95% ${(r.low * 100).toFixed(0)}-${(r.high * 100).toFixed(0)})` : "none");

export function summarize(all: readonly Scored[]) {
  const honest = all.filter((s) => s.fibs.length === 0);
  // Some edits are fully hidden, or below the size that counts. Only edits with visible, clear-cut evidence are scored.
  const fibbed = all.filter((s) => s.fibbed);
  return {
    thresholds: THRESHOLDS_VERSION,
    pictures: all.length,
    scenes: new Set(all.map((s) => s.scene)).size,
    fibs: { caught: rate(fibbed, (s) => whole(s) === "caught"), byHand: rate(fibbed, (s) => whole(s) === "by-hand"), wronglyPassed: rate(fibbed, (s) => whole(s) === "passed") },
    honest: { falseAlarm: rate(honest, (s) => whole(s) === "caught"), byHand: rate(honest, (s) => whole(s) === "by-hand"), passed: rate(honest, (s) => whole(s) === "passed") },
    checks: SHIRT_CHECKS.map((check) => {
      const bad = all.filter((s) => s.truth[check] === "changed");
      const good = all.filter((s) => s.truth[check] === "ok");
      return {
        check,
        caught: rate(bad, (s) => s.said[check] === "changed"),
        missed: rate(bad, (s) => s.said[check] === "ok"),
        falseAlarm: rate(good, (s) => s.said[check] === "changed"),
        couldNotCheck: rate([...bad, ...good], (s) => s.said[check] === "unchecked"),
      };
    }),
    medianMs: [...all].map((s) => s.ms).sort((a, b) => a - b)[Math.floor(all.length / 2)] ?? 0,
  };
}

if (process.argv[1]?.endsWith("score.ts")) {
  const [seed = 1, scenes = 40] = process.argv.slice(2).filter((a) => /^\d+$/.test(a)).map(Number);
  const scored: Scored[] = [];
  for (const c of heldOutCases({ seed, scenes })) {
    const { reading: _reading, ...s } = scoreCase(c);
    scored.push(s);
  }
  const sum = summarize(scored);
  console.log(`Held-out simulated pictures, seed ${seed}. ${sum.pictures} pictures of ${sum.scenes} scenes. Thresholds ${sum.thresholds}. Median ${sum.medianMs.toFixed(0)} ms.`);
  console.log(`Fibs    caught ${show(sum.fibs.caught)} | by hand ${show(sum.fibs.byHand)} | wrongly passed ${show(sum.fibs.wronglyPassed)}`);
  console.log(`Honest  false alarm ${show(sum.honest.falseAlarm)} | by hand ${show(sum.honest.byHand)} | passed ${show(sum.honest.passed)}`);
  for (const c of sum.checks) console.log(`${c.check.padEnd(7)} caught ${show(c.caught)} | missed ${show(c.missed)} | false alarm ${show(c.falseAlarm)} | could not check ${show(c.couldNotCheck)}`);
  const json = process.argv.indexOf("--json");
  if (json > 0) writeFileSync(process.argv[json + 1]!, JSON.stringify({ seed, summary: sum, cases: scored }, null, 1));
}
