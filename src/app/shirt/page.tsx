import type { Metadata } from "next";
import Link from "next/link";
import { createDesign, SHIRT_VERSION, type DesignId } from "@/core/shirt/design";
import designs from "@/sample/data/designs.json";
import { BlurTest } from "@/ui/blur-test";
import { Flat } from "@/ui/garment";
import { ShirtPlay } from "@/ui/shirt-play";
import { SPOTS } from "@/ui/shirt-spots";
import { Title } from "@/ui/title";

export const metadata: Metadata = { title: "The test shirt", description: "A shirt we know by heart. Four designs you can download and use." };

const OTHERS: readonly { id: DesignId; text: string }[] = [
  { id: "grid", text: "60 small squares. Finer detail, but small numbers are the first thing a soft picture loses." },
  { id: "stripes", text: "13 stripes of known height. A good ruler for length and a poor one for everything else." },
  { id: "plain", text: "Nothing on it, on purpose. If the engine prints something here, it made that up." },
];
const RANKED = ["blocks", "grid", "stripes"] as const;
const name = (id: DesignId): string => createDesign(id).name;
const scoreOf = (level: (typeof designs.levels)[number], id: string) => level.scores.find((s) => s.designId === id)!;
const alarms = (id: string): number => designs.levels.reduce((n, level) => n + scoreOf(level, id).falseAlarms, 0);
const TRIED = designs.people * designs.levels.length;

const Downloads = ({ id }: { id: DesignId }) => (
  <p className="flex flex-wrap gap-x-5">
    <a className="inline-flex min-h-11 items-center font-semibold underline" href={`/api/shirt?design=${id}&format=svg&download=1`} download>Picture (SVG)<span className="sr-only"> of the {name(id)} shirt</span></a>
    <a className="inline-flex min-h-11 items-center font-semibold underline" href={`/api/shirt?design=${id}&format=json&download=1`} download>Answers (JSON)<span className="sr-only"> for the {name(id)} shirt</span></a>
  </p>
);

export default function ShirtPage() {
  return (
    <>
      <ShirtPlay spots={SPOTS}>
        <Title fib="A shirt we snow by heart" className="max-w-[9ch]">A shirt we know by heart</Title>
        <p className="mt-5 max-w-[44ch] text-lg">Six colors, 28 numbers. No two rows match, not even in a mirror, so a swapped square never looks right.</p>
      </ShirtPlay>

      <section className="wrap mt-20 lg:mt-28" aria-labelledby="tougher">
        <div className="grid items-end gap-x-14 gap-y-4 lg:grid-cols-2">
          <h2 id="tougher" className="heading max-w-[18ch]">Big blocks last longest in a blurry picture</h2>
          <p className="max-w-[62ch] text-lg">Try-on engines lose small details. So we blurred honest pictures on purpose, on {designs.people} people, and counted how many of our eight checks each shirt could still answer.</p>
        </div>
        <div className="mt-8"><BlurTest designs={RANKED.map((id) => ({ id, name: name(id) }))} levels={designs.levels.map((l) => ({ name: l.name, shares: RANKED.map((id) => scoreOf(l, id).checksAnswered) }))} /></div>
        <div className="mt-8 flex flex-wrap items-center justify-between gap-x-14 gap-y-6">
        <p className="max-w-[66ch]">A checker can also cry wolf. In these {TRIED} honest pictures per shirt, the stripes raised {alarms("stripes")} false alarms, the fine grid {alarms("grid")} and the big blocks {alarms("blocks")}. <span className="text-soft">All of this is simulated. Real engines may rank the shirts differently.</span></p>
        <Link href="/audits/sample-update/shirt/m4" className="btn">See the shirt catch a fib</Link>
        </div>
      </section>

      <section className="wrap mt-24 lg:mt-32" aria-labelledby="others">
        <div className="grid items-end gap-x-14 gap-y-4 lg:grid-cols-2">
          <h2 id="others" className="heading">Take a shirt with you</h2>
          <p className="max-w-[62ch] text-lg">The picture goes to the try-on engine. The answers say what belongs where. Version {SHIRT_VERSION}, seed {createDesign("blocks").seed}: the same two numbers always give the same shirt.</p>
        </div>
        <ul className="mt-10 grid grid-cols-2 gap-x-4 gap-y-10 sm:gap-x-8 lg:grid-cols-4">
          {[{ id: "blocks" as const, text: "28 squares, the one we use. Large enough to survive a soft picture." }, ...OTHERS].map(({ id, text }) => (
            <li key={id} className="rise flex flex-col">
              <Flat garment={`test-shirt-${id}`} alt={`${name(id)} test shirt, laid flat`} sizes="(min-width: 64rem) 320px, 46vw" />
              <h3 className="mt-4 text-xl">{name(id)}</h3>
              <p className="mt-1 grow">{text}</p>
              <Downloads id={id} />
            </li>
          ))}
        </ul>
      </section>
    </>
  );
}
