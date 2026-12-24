/**
 * Which test-shirt design lets us measure the most. Pure: give it readings, get a ranking.
 */
import { SHIRT_CHECKS, type Reading } from "../domain";
import type { DesignId } from "./design";

export interface DesignSample { designId: DesignId; personId: string; reading: Reading }

export interface DesignScore {
  designId: DesignId;
  pictures: number;
  /** Share of marks that were not hidden or unreadable. */
  readable: number;
  /** Share of all marks found present. Reported only: a low number may be a true fib, not a weak design. */
  survived: number;
  /** Share of the seven shirt checks that came out "ok" or "changed". */
  checksAnswered: number;
}

export interface DesignComparison { ranking: DesignScore[]; best: DesignId | null; because: string }

/** Below this, most marks were out of sight and the design cannot be trusted to see a fib. */
const MIN_READABLE = 0.5;

const share = (part: number, whole: number): number => (whole === 0 ? 0 : part / whole);
const percent = (v: number): string => `${Math.round(v * 100)} percent`;

function score(designId: DesignId, samples: readonly DesignSample[]): DesignScore {
  const marks = samples.flatMap((s) => s.reading.marks);
  const answered = samples.reduce((n, s) => n + SHIRT_CHECKS.filter((check) => {
    const outcome = s.reading.findings.find((f) => f.check === check)?.outcome;
    return outcome === "ok" || outcome === "changed";
  }).length, 0);
  return {
    designId,
    pictures: samples.length,
    readable: share(marks.filter((m) => m.state !== "hidden" && m.state !== "unreadable").length, marks.length),
    survived: share(marks.filter((m) => m.state === "present").length, marks.length),
    checksAnswered: share(answered, samples.length * SHIRT_CHECKS.length),
  };
}

/** What we can measure comes first, then how much of the print stays readable. The name only breaks exact ties. */
const byMeasuring = (a: DesignScore, b: DesignScore): number =>
  b.checksAnswered - a.checksAnswered || b.readable - a.readable || a.designId.localeCompare(b.designId);

export function compareDesigns(samples: readonly DesignSample[]): DesignComparison {
  const groups = Map.groupBy(samples, (s) => s.designId);
  const ranking = [...groups.entries()].map(([id, group]) => score(id, group)).sort(byMeasuring);
  const winner = ranking.find((r) => r.readable >= MIN_READABLE) ?? null;
  return { ranking, best: winner?.designId ?? null, because: explain(ranking, winner) };
}

const summary = (s: DesignScore): string =>
  `"${s.designId}" answered ${percent(s.checksAnswered)} of the checks and kept ${percent(s.readable)} of its marks readable over ${s.pictures} ${s.pictures === 1 ? "picture" : "pictures"}`;

function explain(ranking: readonly DesignScore[], winner: DesignScore | null): string {
  const top = ranking[0];
  if (!top) return "There are no pictures to compare.";
  if (!winner) return `No design kept at least half its marks readable; at the top of the ranking, ${summary(top)}.`;
  const next = ranking.find((r) => r !== winner);
  if (!next) return `${summary(winner)}, and there was no other design to compare it with.`;
  if (ranking.indexOf(next) < ranking.indexOf(winner)) {
    return `${summary(winner)}, chosen over "${next.designId}", which answered ${percent(next.checksAnswered)} but kept only ${percent(next.readable)} of its marks readable.`;
  }
  const level = next.checksAnswered === winner.checksAnswered && next.readable === winner.readable;
  return `${summary(winner)}, ${level ? "level with" : "ahead of"} "${next.designId}" at ${percent(next.checksAnswered)} and ${percent(next.readable)}.`;
}
