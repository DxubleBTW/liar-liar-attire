/**
 * The blind test. The pictures come from a third generator whose author saw neither the detector nor the two earlier
 * simulators. The detector was frozen and committed before this script first ran. Every picture is simulated:
 * the numbers describe our checker, not Clothsy.
 *
 * Usage: npx tsx eval/blind.ts <shirts|products> [seed] [scenes] [--json file]
 */
import { fork } from "node:child_process";
import { writeFileSync } from "node:fs";
import { availableParallelism } from "node:os";
import { fileURLToPath } from "node:url";
import { PRODUCTS, productRaster } from "@/catalog/products";
import type { Finding, Outcome, Reading, Verdict } from "@/core/domain";
import { decide } from "@/core/verdict";
import { readTestShirt } from "@/core/detector/read-shirt";
import { THRESHOLDS_VERSION } from "@/core/detector/thresholds";
import { calibrate, type Calibration } from "@/core/product/calibrate";
import { readProduct } from "@/core/product/read-product";
import { createDesign } from "@/core/shirt/design";
import { productCases, shirtCases, type Truth } from "./final/generate";
import { rate, show } from "./rate";

interface Scored {
  verdict?: Verdict;
  id: string;
  scene: string;
  what: string;
  fib: string | null;
  isFib: boolean | "ambiguous";
  truth: Record<string, Truth>;
  conditions: string[];
  said: Record<string, Outcome>;
  measured: Record<string, number | null>;
  ms: number;
}
const said = (findings: readonly Finding[]): Pick<Scored, "said" | "measured"> => ({
  said: Object.fromEntries(findings.map((f) => [f.check, f.outcome])),
  measured: Object.fromEntries(findings.map((f) => [f.check, f.measured])),
});

type Only = (scene: number) => boolean;

function* shirts(seed: number, scenes: number, only: Only): Iterable<Scored> {
  for (const c of shirtCases({ seed, scenes, only })) {
    const reading = readTestShirt(c.image, createDesign(c.designId));
    yield { id: c.id, scene: c.scene, what: c.designId, fib: c.fib, isFib: c.isFib, truth: c.truth, conditions: c.conditions, ms: reading.measuredInMs, ...said(reading.findings) };
  }
}

function* products(seed: number, scenes: number, only: Only): Iterable<Scored> {
  const scale = 0.5;
  const design = createDesign("blocks");
  const garments = PRODUCTS.map((p) => ({ id: p.id, flat: productRaster(p.id, scale), scale, hemY: p.hemY, logo: p.logo, stripes: p.stripes }));
  const rulers = new Map<string, Calibration | null>();
  let shirt: Reading | null = null;
  for (const c of productCases({ seed, scenes, garments, only })) {
    if (!rulers.has(c.scene)) {
      rulers.clear();
      shirt = readTestShirt(c.shirt, design, c.before);
      rulers.set(c.scene, calibrate(c.shirt, design, shirt));
    }
    const drawing = garments.find((g) => g.id === c.productId)!;
    const reading = readProduct({ image: c.image, before: c.before, calibration: rulers.get(c.scene) ?? null }, drawing);
    yield { verdict: decide({ product: [reading], shirt }).verdict, id: c.id, scene: c.scene, what: c.productId, fib: c.fib, isFib: c.isFib, truth: c.truth, conditions: c.conditions, ms: reading.measuredInMs, ...said(reading.findings) };
  }
}

const [kind = "shirts"] = process.argv.slice(2);
const [seed = 7001, scenes = 40] = process.argv.slice(3).filter((a) => /^\d+$/.test(a)).map(Number);
const score = (only: Only): Scored[] => [...(kind === "products" ? products(seed, scenes, only) : shirts(seed, scenes, only))];

/** Scenes do not depend on each other, so several processes each take every n-th one. */
const WORKERS = Math.max(1, Math.min(8, Math.floor(availableParallelism() / 3), scenes));
const PART = "BLIND_PART";
const askWorker = (part: number): Promise<Scored[]> => new Promise((resolve, reject) => {
  const child = fork(fileURLToPath(import.meta.url), [kind, String(seed), String(scenes)], { env: { ...process.env, [PART]: String(part) } });
  let cases: Scored[] | null = null;
  child.on("message", (m) => { cases = m as Scored[]; });
  child.on("error", reject);
  child.on("exit", (code) => (code === 0 && cases ? resolve(cases) : reject(new Error(`Part ${part} stopped with code ${code}.`))));
});
if (process.env[PART] !== undefined) {
  const mine = score((scene) => scene % WORKERS === Number(process.env[PART]));
  await new Promise((sent) => process.send!(mine, sent));
  process.exit(0);
}
const parts = await Promise.all(Array.from({ length: WORKERS }, (_, part) => askWorker(part)));
const sceneNumber = (s: Scored): number => Number(s.scene.replace(/\D/g, ""));
const all = parts.flat().sort((a, b) => sceneNumber(a) - sceneNumber(b));

/** Small numbers only matter for small print. Placement needs the original photo, which the shirt scenes do not have. */
const NEEDS_MORE = new Set(["numbers", "place"]);

/** Detector outcomes, independent of the shop verdict. */
const whole = (s: Scored): "caught" | "by-hand" | "passed" => {
  const outcomes = Object.entries(s.said);
  if (outcomes.some(([, o]) => o === "changed")) return "caught";
  return outcomes.some(([k, o]) => o === "unchecked" && !NEEDS_MORE.has(k)) ? "by-hand" : "passed";
};
const fibs = all.filter((s) => s.isFib === true);
const honest = all.filter((s) => s.fib === null);
const checks = [...new Set(all.flatMap((s) => Object.keys(s.said)))];
const verdicts = (cases: Scored[]) => ({
  safe: cases.filter(c => c.verdict === "safe").length,
  warn: cases.filter(c => c.verdict === "warn").length,
  check: cases.filter(c => c.verdict === "check").length,
});
const summary = {
  verdicts: kind === "products" ? { fibs: verdicts(fibs), honest: verdicts(honest) } : null,
  kind, seed, thresholds: THRESHOLDS_VERSION, pictures: all.length, scenes: new Set(all.map((s) => s.scene)).size,
  fibs: { caught: rate(fibs, (s) => whole(s) === "caught"), byHand: rate(fibs, (s) => whole(s) === "by-hand"), wronglyPassed: rate(fibs, (s) => whole(s) === "passed") },
  honest: { falseAlarm: rate(honest, (s) => whole(s) === "caught"), byHand: rate(honest, (s) => whole(s) === "by-hand"), passed: rate(honest, (s) => whole(s) === "passed") },
  checks: checks.map((check) => {
    const bad = all.filter((s) => s.truth[check] === "changed" && s.said[check]);
    const good = all.filter((s) => s.truth[check] === "ok" && s.said[check]);
    return { check, caught: rate(bad, (s) => s.said[check] === "changed"), missed: rate(bad, (s) => s.said[check] === "ok"), falseAlarm: rate(good, (s) => s.said[check] === "changed"), couldNotCheck: rate([...bad, ...good], (s) => s.said[check] === "unchecked") };
  }),
  medianMs: all.map((s) => s.ms).sort((a, b) => a - b)[Math.floor(all.length / 2)] ?? 0,
};
console.log(`Blind simulated ${kind}, seed ${seed}. ${summary.pictures} pictures of ${summary.scenes} scenes. Thresholds ${summary.thresholds}. Median ${summary.medianMs.toFixed(0)} ms.`);
console.log(`Fibs    caught ${show(summary.fibs.caught)} | by hand ${show(summary.fibs.byHand)} | wrongly passed ${show(summary.fibs.wronglyPassed)}`);
console.log(`Honest  false alarm ${show(summary.honest.falseAlarm)} | by hand ${show(summary.honest.byHand)} | passed ${show(summary.honest.passed)}`);
for (const c of summary.checks) console.log(`${c.check.padEnd(10)} caught ${show(c.caught)} | missed ${show(c.missed)} | false alarm ${show(c.falseAlarm)} | could not check ${show(c.couldNotCheck)}`);
if (summary.verdicts) for (const [label, counts] of Object.entries(summary.verdicts)) {
  console.log(`Shop verdicts for ${label}: safe ${counts.safe}, warn ${counts.warn}, check ${counts.check}`);
}
const json = process.argv.indexOf("--json");
if (json > 0) writeFileSync(process.argv[json + 1]!, JSON.stringify({ summary, cases: all }, null, 1));
