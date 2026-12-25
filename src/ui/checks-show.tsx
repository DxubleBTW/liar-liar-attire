"use client";
/** The eight checks on the test shirt. Pick one and the shirt shows the fib that it looks for. */
import { useRef, type CSSProperties, type KeyboardEvent } from "react";
import { FIBS, type Fib } from "./fib-poses";
import { PlayIcon } from "./icons";
import { LiveShirt } from "./live-shirt";
import type { Spot } from "./shirt-spots";
import { useShow } from "./use-show";

export interface ShirtCheck { check: Fib; name: string; looks: string; limit: string; why: string }
const STAY = 3600;

export function ChecksShow({ checks, spots, children }: { checks: readonly ShirtCheck[]; spots: readonly Spot[]; children: React.ReactNode }) {
  const { box, at, playing, pick, toggle } = useShow<HTMLDivElement>(checks.length, STAY);
  const tabs = useRef<(HTMLButtonElement | null)[]>([]);
  const now = checks[at]!;
  const fib = FIBS[now.check];
  const keys = (e: KeyboardEvent): void => {
    const by = { ArrowRight: 1, ArrowDown: 1, ArrowLeft: -1, ArrowUp: -1 }[e.key];
    if (!by) return;
    e.preventDefault();
    const next = (at + by + checks.length) % checks.length;
    pick(next);
    tabs.current[next]?.focus();
  };
  return (
    <div ref={box} className="wrap grid items-center gap-x-14 gap-y-8 pt-6 lg:min-h-[calc(100svh-4rem)] grid-cols-1 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.05fr)]">
      <div className="max-lg:contents">
        <div>
        {children}
        <div className="mt-7 flex flex-wrap gap-2" role="tablist" aria-label="Checks on the test shirt" onKeyDown={keys}>
          {checks.map((c, i) => (
            <button key={c.check} ref={(b) => { tabs.current[i] = b; }} type="button" role="tab" id={`tab-${c.check}`} aria-controls="check-says" aria-selected={i === at} tabIndex={i === at ? 0 : -1} data-timed={i === at && playing} style={{ "--stay": `${STAY}ms` } as CSSProperties} className="pick" onClick={() => pick(i)}>{c.name}</button>
          ))}
        </div>
        </div>
        <div id="check-says" role="tabpanel" aria-labelledby={`tab-${now.check}`} className="max-lg:order-3 lg:mt-6 lg:min-h-[15.5rem]">
          <p key={now.check} className="big-turn font-display text-[clamp(1.7rem,2.5vw,2.4rem)] leading-[1.08]">{now.looks}</p>
          <dl className="mt-4 grid gap-3">
            <div><dt className="text-base text-soft">It counts as changed past</dt><dd className="font-semibold">{now.limit}</dd></div>
            <div><dt className="text-base text-soft">Why there</dt><dd className="max-w-[46ch]">{now.why}</dd></div>
          </dl>
        </div>
      </div>
      <div>
        <LiveShirt spots={spots} label={`Drawing of the test shirt with a fib on it: ${fib.says}`} pose={fib.pose} caught={fib.caught} hem={fib.hem ?? 0} drop={fib.drop ?? 0} />
        <div className="mt-3 flex min-h-11 items-center justify-center gap-4">
          <p className="font-semibold">{fib.says}</p>
          <button type="button" onClick={toggle} className="pick" aria-label={playing ? "Pause the drawing" : "Play all checks"}><PlayIcon playing={playing} />{playing ? "Pause" : "Play"}</button>
        </div>
      </div>
    </div>
  );
}
