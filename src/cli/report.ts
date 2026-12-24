/**
 * The contact sheet for the first live test: one plain HTML file next to the pictures it shows.
 * Everything inserted is escaped, because findings and file names are data, not markup.
 */
import type { Reading } from "@/core/domain";
import type { DesignComparison } from "@/core/shirt/compare";
import type { DesignId } from "@/core/shirt/design";
import { dateTime, seconds } from "./live-session";

export type PairOutcome =
  | {
      status: "done";
      file: string;
      tryOnId: string;
      capturedAt: string;
      latencyMs: number;
      /** True when this run used a result paid for by an earlier run. */
      reused: boolean;
      reading: Reading | null;
      /** Why there is no reading, when there is none. */
      measureProblem: string | null;
    }
  | { status: "failed"; message: string };

export interface PairResult {
  designId: DesignId;
  personId: string;
  personName: string;
  personLabel: string;
  photoFile: string | null;
  outcome: PairOutcome;
}

/** A design whose marks did not survive, and why we say so. */
export interface LostDesign { designId: DesignId; why: string }

export const FALLBACK_ORDER = "If the marks do not survive, try in this order: larger marks, then color blocks and stripes, then real garments compared across people.";

const escape = (text: string): string =>
  text.replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;").replaceAll('"', "&quot;").replaceAll("'", "&#39;");

const percent = (v: number): string => `${Math.round(v * 100)}%`;

const OUTCOME_WORD = { ok: "Kept", changed: "Changed", unchecked: "Could not check" } as const;

function findings(outcome: Extract<PairOutcome, { status: "done" }>): string {
  if (!outcome.reading) return `<p class="problem">${escape(outcome.measureProblem ?? "This picture could not be measured.")}</p>`;
  const marks = outcome.reading.marks;
  const present = marks.filter((m) => m.state === "present").length;
  const readable = marks.filter((m) => m.state !== "hidden" && m.state !== "unreadable").length;
  const rows = outcome.reading.findings
    .map((f) => `<li><strong>${escape(OUTCOME_WORD[f.outcome])}</strong>, ${escape(f.check)}: ${escape(f.headline)}</li>`)
    .join("");
  return `<p>Marks: ${present} of ${marks.length} in place, ${readable} readable.</p><ul>${rows}</ul>`;
}

function pairCard(pair: PairResult): string {
  const photo = pair.photoFile
    ? `<figure><img src="${escape(pair.photoFile)}" alt="Original photo of ${escape(pair.personName)}"><figcaption>${escape(pair.personLabel)}<br>Original photo</figcaption></figure>`
    : `<figure><p class="problem">The original photo is missing.</p></figure>`;
  const { outcome } = pair;
  const result =
    outcome.status === "done"
      ? `<figure><img src="${escape(outcome.file)}" alt="AI-generated try-on of the ${escape(pair.designId)} shirt on ${escape(pair.personName)}"><figcaption>AI-generated try-on<br>${escape(dateTime(outcome.capturedAt))}<br>Took ${escape(seconds(outcome.latencyMs))}${outcome.reused ? ", paid for in an earlier run" : ""}<br>Clothsy try-on ${escape(outcome.tryOnId)}</figcaption></figure>`
      : `<figure><p class="problem">No result: ${escape(outcome.message)}</p></figure>`;
  const notes = outcome.status === "done" ? findings(outcome) : "";
  return `<section class="pair"><h3>"${escape(pair.designId)}" shirt on ${escape(pair.personName)}</h3><div class="row">${photo}${result}<div class="notes">${notes}</div></div></section>`;
}

function ranking(comparison: DesignComparison): string {
  if (comparison.ranking.length === 0) return "<p>No design has a measured picture yet, so there is no ranking.</p>";
  const rows = comparison.ranking
    .map((s, i) => `<tr><td>${i + 1}</td><td>${escape(s.designId)}</td><td>${s.pictures}</td><td>${percent(s.checksAnswered)}</td><td>${percent(s.readable)}</td><td>${percent(s.survived)}</td></tr>`)
    .join("");
  const best = comparison.best ? `<p><strong>Best design: "${escape(comparison.best)}".</strong></p>` : "<p><strong>No design came out usable.</strong></p>";
  return `${best}<p>Why: ${escape(comparison.because)}</p><table><thead><tr><th>Rank</th><th>Design</th><th>Pictures</th><th>Checks answered</th><th>Marks readable</th><th>Marks in place</th></tr></thead><tbody>${rows}</tbody></table>`;
}

function lostSection(lost: readonly LostDesign[]): string {
  if (lost.length === 0) return "";
  const items = lost.map((l) => `<li>"${escape(l.designId)}": ${escape(l.why)}</li>`).join("");
  return `<section class="lost"><h2>Marks that did not survive</h2><ul>${items}</ul><p>${escape(FALLBACK_ORDER)}</p></section>`;
}

export function firstTestReport(input: { generatedAt: string; pairs: readonly PairResult[]; comparison: DesignComparison; lost: readonly LostDesign[] }): string {
  const done = input.pairs.filter((p) => p.outcome.status === "done").length;
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<title>First live test: Clothsy try-ons</title>
<style>
body { font-family: system-ui, sans-serif; margin: 2rem; color: #16131c; max-width: 1200px; }
.row { display: flex; gap: 1rem; align-items: flex-start; }
figure { margin: 0; width: 240px; }
img { width: 240px; height: auto; border: 1px solid #ccc; }
figcaption { font-size: 0.85rem; margin-top: 0.25rem; }
.notes { flex: 1; font-size: 0.9rem; }
.pair { border-top: 1px solid #ddd; padding: 1rem 0; }
.problem { color: #7a1f1f; font-weight: 600; }
.lost { border: 2px solid #7a1f1f; padding: 0 1rem; margin: 1rem 0; }
table { border-collapse: collapse; }
td, th { border: 1px solid #ccc; padding: 0.25rem 0.5rem; text-align: left; }
</style>
</head>
<body>
<h1>First live test: Clothsy try-ons</h1>
<p>Made ${escape(dateTime(input.generatedAt))}. ${done} of ${input.pairs.length} try-ons finished. Every person shown is a fictional AI-generated person, and every result is an AI-generated try-on.</p>
<h2>Which design measures best</h2>
${ranking(input.comparison)}
${lostSection(input.lost)}
<h2>Every try-on</h2>
${input.pairs.map(pairCard).join("\n")}
</body>
</html>
`;
}
