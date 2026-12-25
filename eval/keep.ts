/**
 * Keeps the summary of one blind run for the method page. Case lists stay out: they are large, and the seed remakes them.
 * Usage: npx tsx eval/keep.ts <run.json> <name> <commit> <first|film|now> <date> "<what this run was>"
 */
import { readFileSync, writeFileSync } from "node:fs";

const [file, name, commit, stage, ranOn, note] = process.argv.slice(2);
if (!file || !name || !commit || !stage || !ranOn || !note) throw new Error("Six values are needed. See the top of this file.");
const run = JSON.parse(readFileSync(file, "utf8")) as { seed?: number; summary: Record<string, unknown> };
const summary = { kind: "shirts", seed: run.seed, ...run.summary };
writeFileSync(`eval/results/${name}.json`, `${JSON.stringify({ name, stage, commit, ranOn, note, summary }, null, 1)}\n`);
