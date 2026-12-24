/** Small drawings that carry meaning next to words, never instead of them. */
import type { Drift } from "@/core/audit";
import type { MarkState, Outcome, Verdict } from "@/core/domain";

const Svg = ({ children, className = "size-[1.05em]" }: { children: React.ReactNode; className?: string | undefined }) => (
  <svg viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" className={`${className} shrink-0`}>{children}</svg>
);
const tick = <path d="M4 10.8 8.2 15 16 5.6" />;
const bang = <path d="M10 3.5v8M10 16.2v.1" />;
const flame = <path d="M10 2.2c.6 3 4.9 4.9 4.9 9.4A4.9 4.9 0 0 1 10 17.5a4.9 4.9 0 0 1-4.9-5.6c.2-1.7 1.3-2.6 1.9-4 .8.7 1.2 1.3 1.4 2.3C9.9 8.4 10.5 5.2 10 2.2Z" />;
const question = <path d="M6.6 7.2A3.4 3.4 0 0 1 10 4.2c2 0 3.4 1.2 3.4 3 0 2.3-3.4 2.5-3.4 4.9M10 16.2v.1" />;
const eye = <><path d="M1.8 10S4.8 4.6 10 4.6 18.2 10 18.2 10 15.2 15.4 10 15.4 1.8 10 1.8 10Z" /><circle cx="10" cy="10" r="2.2" /></>;

export const VerdictIcon = ({ verdict, className }: { verdict: Verdict | null; className?: string }) => <Svg className={className}>{verdict === "safe" ? tick : verdict === "warn" ? bang : verdict === "check" ? eye : <path d="M5 10h.1M10 10h.1M15 10h.1" />}</Svg>;
export const OutcomeIcon = ({ outcome, className }: { outcome: Outcome; className?: string }) => <Svg className={className}>{outcome === "ok" ? tick : outcome === "changed" ? flame : question}</Svg>;
export const MarkIcon = ({ state }: { state: MarkState }) => <Svg>{state === "present" ? tick : state === "hidden" || state === "unreadable" ? question : flame}</Svg>;
export const DriftIcon = ({ drift }: { drift: Drift }) => <Svg>{drift === "worse" ? <path d="M10 3.5v13M4.5 11l5.5 5.5L15.5 11" /> : drift === "better" ? <path d="M10 16.5v-13M4.5 9 10 3.5 15.5 9" /> : <path d="M4 10h12" />}</Svg>;
