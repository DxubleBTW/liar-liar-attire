"use client";
/** The top of the test-shirt page: take squares off the shirt, or swap two, and it says exactly what changed. */
import { useState } from "react";
import type { Pose } from "./fib-poses";
import { LiveShirt } from "./live-shirt";
import { placeOf, type Spot } from "./shirt-spots";

const list = (ns: readonly number[]): string => (ns.length < 2 ? ns.join("") : `${ns.slice(0, -1).join(", ")} and ${ns.at(-1)}`);

export function ShirtPlay({ spots, children }: { spots: readonly Spot[]; children: React.ReactNode }) {
  const [gone, setGone] = useState<readonly number[]>([]);
  const [swap, setSwap] = useState<readonly [Spot, Spot] | null>(null);
  const tap = (s: Spot): void => { setSwap(null); setGone(gone.includes(s.number) ? gone.filter((n) => n !== s.number) : [...gone, s.number].sort((a, b) => a - b)); };
  const trade = (): void => {
    const a = spots[Math.floor(Math.random() * spots.length)]!;
    const others = spots.filter((s) => s.color !== a.color && (s.number !== swap?.[0].number));
    setGone([]);
    setSwap([a, others[Math.floor(Math.random() * others.length)]!]);
  };
  const pose = (s: Spot): Pose => {
    if (gone.includes(s.number)) return { gone: true };
    if (swap?.[0].number === s.number) return { dx: swap[1].x - s.x, dy: swap[1].y - s.y };
    if (swap?.[1].number === s.number) return { dx: swap[0].x - s.x, dy: swap[0].y - s.y };
    return {};
  };
  const last = spots.find((s) => s.number === gone.at(-1));
  const pair = swap ? [...swap].sort((a, b) => a.number - b.number) : null;
  const told = pair ? { big: `${pair[0]!.number}, ${pair[1]!.number}`, unit: "traded places", says: `${pair[0]!.number} is ${pair[0]!.color} and belongs in ${placeOf(pair[0]!)}. Now ${pair[1]!.number} is there.` }
    : gone.length === spots.length ? { big: "28", unit: "are gone", says: "That is a plain white shirt." }
      : gone.length > 1 ? { big: String(gone.length), unit: "are gone", says: `Squares ${list(gone)}.` }
        : last ? { big: String(last.number), unit: "is gone", says: `It was ${last.color}, in ${placeOf(last)}.` }
          : { big: "28", unit: "in place", says: "Tap a square to take it off. We always know which one." };

  return (
    <div className="wrap grid items-center gap-x-14 gap-y-6 pt-6 lg:min-h-[calc(100svh-4rem)] grid-cols-1 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.08fr)]">
      <div className="max-lg:contents">
        <div>{children}</div>
        <div className="max-lg:order-3 lg:mt-8">
          <div aria-live="polite">
            <p className="flex flex-wrap items-baseline gap-x-3 text-xl font-semibold"><span key={told.big} className="big-turn font-display text-[clamp(3.4rem,6.4vw,6rem)] leading-none">{told.big}</span>{told.unit}</p>
            <p className="mt-1 min-h-[3em] max-w-[46ch] text-lg">{told.says}</p>
          </div>
          <div className="mt-3 flex flex-wrap gap-2">
            <button type="button" className="btn" onClick={trade}>Swap two squares</button>
            <button type="button" className="btn btn-plain" disabled={!gone.length && !swap} onClick={() => { setGone([]); setSwap(null); }}>Put them back</button>
          </div>
        </div>
      </div>
      <LiveShirt spots={spots} label="The test shirt. Every square is a button that takes it off or puts it back." pose={pose} caught={pair ? pair.map((s) => s.number) : []} onTap={tap} />
    </div>
  );
}
