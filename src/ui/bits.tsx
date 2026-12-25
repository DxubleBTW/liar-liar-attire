/** The small pieces every page shares: verdict tags, picture labels, evidence rows. */
import { VERDICT_LABEL, type Finding, type Mode, type Outcome, type Source, type Verdict } from "@/core/domain";
import { OutcomeIcon, VerdictIcon } from "./icons";

export function VerdictTag({ verdict, className = "" }: { verdict: Verdict | null; className?: string }) {
  return (
    <span className={`tag ${className}`}>
      <VerdictIcon verdict={verdict} className="tile-turn" />
      {verdict ? VERDICT_LABEL[verdict] : "Not checked yet"}
    </span>
  );
}

export const pictureLabel = (mode: Mode): string => (mode === "simulated" ? "Simulated try-on" : "AI-generated try-on");

const day = new Intl.DateTimeFormat("en-US", { dateStyle: "medium", timeStyle: "short", timeZone: "UTC" });
export const when = (iso: string): string => `${day.format(new Date(iso))} UTC`;
const date = new Intl.DateTimeFormat("en-US", { dateStyle: "medium", timeZone: "UTC" });
const clock = new Intl.DateTimeFormat("en-US", { timeStyle: "short", timeZone: "UTC" });
/** "on Dec 24, 2026, between 6:19 PM and 8:29 PM UTC", with the day said once when both times are on it. */
export function span(from: string, to: string): string {
  const a = new Date(from), b = new Date(to);
  if (when(from) === when(to)) return `on ${when(from)}`;
  if (date.format(a) !== date.format(b)) return `between ${when(from)} and ${when(to)}`;
  return `on ${date.format(a)}, between ${clock.format(a)} and ${clock.format(b)} UTC`;
}

export function sourceLine(source: Source): string {
  if (source.mode === "simulated") return `Simulated try-on, made by our own simulator (version ${source.simulatorVersion}). Not a Clothsy result.`;
  const kind = source.mode === "replay" ? "Saved Clothsy result" : "Live Clothsy result";
  return `AI-generated try-on. ${kind} from ${when(source.capturedAt)}.`;
}

const OUTCOME: Record<Outcome, { word: string; tone: string }> = {
  ok: { word: "Matches", tone: "text-good-ink" },
  changed: { word: "Changed", tone: "text-bad-ink" },
  unchecked: { word: "Could not check", tone: "text-soft" },
};
export const CHECK_NAME: Record<Finding["check"], string> = {
  marks: "Squares", order: "Order", hem: "Hem", width: "Width", print: "Print", color: "Color", numbers: "Small numbers", place: "Where it sits", length: "Length", silhouette: "Outline", logo: "Emblem", outfit: "Other clothes",
};

const URGENCY: Record<Outcome, number> = { changed: 0, unchecked: 1, ok: 2 };
/** What changed first, then what we could not see, then what matched. */
export const byUrgency = (findings: readonly Finding[]): Finding[] => [...findings].sort((a, b) => URGENCY[a.outcome] - URGENCY[b.outcome]);
/** "21", "21 and 24", "10, 14 and 15". */
export const listOf = (words: readonly string[]): string => (words.length < 2 ? words.join("") : `${words.slice(0, -1).join(", ")} and ${words.at(-1)}`);

const amount = (f: Finding): string | null => {
  // Where a garment sits is told in words. "100% off" would sound like a sale.
  if (f.measured === null || f.outcome === "unchecked" || f.check === "place") return null;
  const n = Math.abs(f.measured);
  if (f.unit === "percent") return `${n.toFixed(1)}% off, limit ${f.tolerance ?? 0}%`;
  if (f.unit === "delta-e") return `Color distance ${n.toFixed(1)}, limit ${f.tolerance ?? 0}`;
  return null;
};

export function EvidenceRow({ finding }: { finding: Finding }) {
  const { word, tone } = OUTCOME[finding.outcome];
  const size = amount(finding);
  return (
    <li data-lights={finding.outcome === "changed" ? (finding.marks.length ? finding.marks.join(" ") : finding.check) : undefined} className="proof-row grid grid-cols-[2.1rem_1fr] gap-x-3.5 border-t border-line py-4 first:border-t-0">
      <OutcomeIcon outcome={finding.outcome} className="mt-0.5 text-[1.05rem]" />
      <div>
        <p className="flex flex-wrap items-baseline gap-x-3 font-semibold">
          <span>{CHECK_NAME[finding.check]}</span>
          <span className={`text-base font-medium ${tone}`}>{word}{finding.outcome === "changed" && finding.severity === "minor" ? ", a little" : ""}</span>
        </p>
        <p>{finding.headline}</p>
        <p className="text-base text-soft">{finding.because}</p>
        <p className="mt-1 text-sm text-soft tabular-nums">{[size, finding.outcome === "unchecked" ? "" : `${Math.round(finding.confidence * 100)}% sure`].filter(Boolean).join(". ")}</p>
      </div>
    </li>
  );
}
