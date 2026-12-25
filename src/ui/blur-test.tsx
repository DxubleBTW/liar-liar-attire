"use client";
/** Three shirts in the same picture, blurred step by step, and how many checks each one can still answer. */
import Image from "next/image";
import type { CSSProperties } from "react";
import { PlayIcon } from "./icons";
import { useShow } from "./use-show";

export interface BlurLevel { name: string; shares: readonly number[] }
const STAY = 2600;
const pct = (v: number): string => `${Math.round(v * 100)}%`;

export function BlurTest({ designs, levels }: { designs: readonly { id: string; name: string }[]; levels: readonly BlurLevel[] }) {
  const { box, at, playing, pick, toggle } = useShow<HTMLDivElement>(levels.length, STAY);
  const level = levels[at]!;
  const most = Math.max(...level.shares);
  return (
    <div ref={box}>
      <div className="flex flex-wrap items-center gap-2" role="group" aria-label="How blurry the picture is">
        {levels.map((l, i) => <button key={l.name} type="button" className="pick" aria-pressed={i === at} data-timed={i === at && playing} style={{ "--stay": `${STAY}ms` } as CSSProperties} onClick={() => pick(i)}>{l.name}</button>)}
        <button type="button" onClick={toggle} className="ml-1 inline-flex min-h-11 items-center gap-2 px-2 font-semibold"><PlayIcon playing={playing} />{playing ? "Pause" : "Play"}</button>
      </div>
      <ul className="mt-6 grid grid-cols-3 gap-3 sm:gap-6">
        {designs.map(({ id, name }, d) => {
          const share = level.shares[d]!;
          return (
            <li key={id}>
              <span className="relative block aspect-[3/4] overflow-clip rounded-[16px] bg-raised">
                {levels.map((l, i) => <Image key={l.name} src={`/sample/design-${id}-${i + 1}.jpg`} alt={i === at ? `Simulated picture of the ${name} shirt, ${l.name.toLowerCase()}` : ""} aria-hidden={i !== at} fill sizes="(min-width: 64rem) 400px, 30vw" loading="eager" className={`object-cover object-top transition-opacity duration-500 ${i === at ? "" : "opacity-0"}`} />)}
              </span>
              <p className="mt-3 font-semibold leading-tight sm:text-xl">{name}</p>
              <p className="mt-1 flex flex-wrap items-baseline gap-x-2"><span className={`number ${share === most ? "" : "text-soft"}`}>{pct(share)}</span><span className="text-base text-soft">of checks answered</span></p>
              <span aria-hidden="true" className="mt-2 block h-3 overflow-clip rounded-[4px] bg-chip"><span className={`block h-full origin-left rounded-[4px] transition-transform duration-500 ease-(--ease-out) ${share === most ? "bg-ice" : "bg-soft/50"}`} style={{ transform: `scaleX(${share})` }} /></span>
            </li>
          );
        })}
      </ul>
    </div>
  );
}
