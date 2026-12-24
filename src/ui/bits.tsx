/** The small pieces every page shares: verdict tags, picture labels, evidence rows. */
import { VERDICT_LABEL, type Finding, type Mode, type Outcome, type Source, type Verdict } from "@/core/domain";
import { OutcomeIcon, VerdictIcon } from "./icons";

export function VerdictTag({ verdict, className = "" }: { verdict: Verdict | null; className?: string }) {
  return (
    <span className={`tag tag-${verdict ?? "wait"} ${className}`}>
      <VerdictIcon verdict={verdict} />
      {verdict ? VERDICT_LABEL[verdict] : "Not checked yet"}
    </span>
  );
}

export const pictureLabel = (mode: Mode): string => (mode === "simulated" ? "Simulated try-on" : "AI-generated try-on");

const day = new Intl.DateTimeFormat("en-US", { dateStyle: "medium", timeStyle: "short", timeZone: "UTC" });
export const when = (iso: string): string => `${day.format(new Date(iso))} UTC`;

export function sourceLine(source: Source): string {
  if (source.mode === "simulated") return `Simulated try-on, drawn by our own simulator (version ${source.simulatorVersion}). Not a Clothsy result.`;
  const kind = source.mode === "replay" ? "Saved Clothsy result" : "Live Clothsy result";
  return `AI-generated try-on. ${kind} from ${when(source.capturedAt)}.`;
}

const OUTCOME: Record<Outcome, { word: string; tone: string }> = {
  ok: { word: "Matches", tone: "text-calm" },
  changed: { word: "Changed", tone: "text-scorch-ink" },
  unchecked: { word: "Could not check", tone: "text-soft" },
};
export const CHECK_NAME: Record<Finding["check"], string> = {
  marks: "Squares", order: "Order", hem: "Hem", width: "Width", print: "Print", color: "Color", numbers: "Small numbers", place: "Where it sits", length: "Length", silhouette: "Outline", logo: "Emblem", outfit: "Other clothes",
};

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
    <li className="grid grid-cols-[1.5rem_1fr] gap-x-3 border-t border-line py-4 first:border-t-0">
      <span className={`mt-1 ${tone}`}><OutcomeIcon outcome={finding.outcome} className="size-5" /></span>
      <div>
        <p className="flex flex-wrap items-baseline gap-x-3 font-semibold">
          <span>{CHECK_NAME[finding.check]}</span>
          <span className={`text-base font-medium ${tone}`}>{word}{finding.outcome === "changed" && finding.severity === "minor" ? ", a little" : ""}</span>
        </p>
        <p>{finding.headline}</p>
        <p className="text-[0.95rem] text-soft">{finding.because}</p>
        <p className="mt-1 text-sm text-soft tabular-nums">{[size, finding.outcome === "unchecked" ? "" : `${Math.round(finding.confidence * 100)}% sure`].filter(Boolean).join(". ")}</p>
      </div>
    </li>
  );
}
