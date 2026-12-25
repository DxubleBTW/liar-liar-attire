/** One whole split into right, asked a person, and wrong. The table beside it carries every number. */
import type { Rate } from "./results";

export interface Part { name: string; rate: Rate; tone: "right" | "ask" | "wrong" }
const TONE: Record<Part["tone"], string> = { right: "bg-good text-night", ask: "bg-ask text-white", wrong: "bg-bad text-night" };

export function SplitBar({ label, parts }: { label: string; parts: readonly Part[] }) {
  const words = parts.map((p) => `${p.name} ${p.rate.hits} of ${p.rate.of}, ${Math.round(p.rate.rate * 100)}%`).join("; ");
  return (
    <div role="img" aria-label={`${label}: ${words}`} className="grow flex h-10 gap-[3px]">
      {parts.filter((p) => p.rate.hits > 0).map((p) => (
        <div key={p.name} title={`${p.name}: ${p.rate.hits} of ${p.rate.of} (${Math.round(p.rate.rate * 100)}%)`} style={{ flexGrow: p.rate.hits, flexBasis: 0 }} className={`flex min-w-1 items-center rounded-[6px] pl-2.5 text-base font-bold tabular-nums shadow-[inset_0_1px_1px_var(--gloss)] transition-opacity hover:opacity-85 ${TONE[p.tone]}`}>
          {p.rate.rate >= 0.09 ? <span className={p.rate.rate < 0.13 ? "max-sm:hidden" : ""}>{Math.round(p.rate.rate * 100)}%</span> : null}
        </div>
      ))}
    </div>
  );
}

export const SplitKey = ({ names }: { names: readonly (readonly [Part["tone"], string])[] }) => (
  <ul className="flex flex-wrap gap-x-6 gap-y-1">
    {names.map(([tone, name]) => <li key={tone} className="flex items-center gap-2"><span aria-hidden="true" className={`size-4 rounded-[4px] shadow-[inset_0_1px_1px_var(--gloss)] ${TONE[tone]}`} />{name}</li>)}
  </ul>
);
