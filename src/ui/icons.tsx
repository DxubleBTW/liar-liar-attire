/** Small signs that carry meaning next to words, never instead of them. The same signs are on the squares of the first page. */
import type { Drift } from "@/core/audit";
import type { MarkState, Outcome, Verdict } from "@/core/domain";
import { Tile, type Tone } from "./tile";

const Svg = ({ children, className = "size-[1.05em]" }: { children: React.ReactNode; className?: string | undefined }) => (
  <svg viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="2.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" className={`${className} shrink-0`}>{children}</svg>
);
const tick = <path d="M4 10.8 8.2 15 16 5.6" />;
const bang = <path d="M10 3.5v8M10 16.2v.1" />;
const question = <path d="M6.6 7.2A3.4 3.4 0 0 1 10 4.2c2 0 3.4 1.2 3.4 3 0 2.3-3.4 2.5-3.4 4.9M10 16.2v.1" />;
const cross = <path d="m5 5 10 10M15 5 5 15" />;
const dots = <path d="M5 10h.1M10 10h.1M15 10h.1" />;

const VERDICT: Record<Verdict, { tone: Tone; sign: React.ReactNode }> = { safe: { tone: "good", sign: tick }, warn: { tone: "note", sign: bang }, check: { tone: "ask", sign: question } };
const OUTCOME: Record<Outcome, { tone: Tone; sign: React.ReactNode }> = { ok: { tone: "good", sign: tick }, changed: { tone: "bad", sign: cross }, unchecked: { tone: "blank", sign: question } };

export const VerdictIcon = ({ verdict, className }: { verdict: Verdict | null; className?: string }) => <Tile tone={verdict ? VERDICT[verdict].tone : "blank"} {...(className && { className })}><Svg>{verdict ? VERDICT[verdict].sign : dots}</Svg></Tile>;
export const OutcomeIcon = ({ outcome, className }: { outcome: Outcome; className?: string }) => <Tile tone={OUTCOME[outcome].tone} {...(className && { className })}><Svg>{OUTCOME[outcome].sign}</Svg></Tile>;
export const MarkIcon = ({ state }: { state: MarkState }) => <OutcomeIcon outcome={state === "present" ? "ok" : state === "hidden" || state === "unreadable" ? "unchecked" : "changed"} />;
export const DriftIcon = ({ drift }: { drift: Drift }) => <Svg>{drift === "worse" ? <path d="M10 3.5v13M4.5 11l5.5 5.5L15.5 11" /> : drift === "better" ? <path d="M10 16.5v-13M4.5 9 10 3.5 15.5 9" /> : <path d="M4 10h12" />}</Svg>;
export const Down = () => <Svg className="size-5"><path d="m4.5 7.5 5.5 5.5 5.5-5.5" /></Svg>;
export const PlayIcon = ({ playing }: { playing: boolean }) => <Svg className="size-4">{playing ? <path d="M6.5 4v12M13.5 4v12" /> : <path d="M6 3.8v12.4L15.6 10Z" fill="currentColor" />}</Svg>;
