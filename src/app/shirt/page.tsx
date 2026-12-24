import type { Metadata } from "next";
import Image from "next/image";
import Link from "next/link";
import { createDesign, SHIRT_VERSION, type DesignId } from "@/core/shirt/design";
import designs from "@/sample/data/designs.json";
import { Drawing } from "@/ui/drawing";

export const metadata: Metadata = { title: "The test shirt", description: "A shirt covered in answers. Four designs you can download and use." };

const KINDS: readonly { id: DesignId; text: string }[] = [
  { id: "blocks", text: "28 big numbered squares in six colors. No two rows match, not even in a mirror, so we can tell a moved square from a missing one." },
  { id: "grid", text: "60 small squares. Finer detail, but the numbers are the first thing a soft picture loses." },
  { id: "stripes", text: "13 stripes of known height. A good ruler for length and a poor one for everything else." },
  { id: "plain", text: "Nothing on it, on purpose. If the engine prints something here, it made that up." },
];
const RANKED = ["blocks", "grid", "stripes"] as const;
const NAME = Object.fromEntries(KINDS.map((k) => [k.id, createDesign(k.id).name]));
const pct = (v: number): string => `${Math.round(v * 100)}%`;

export default function ShirtPage() {
  return (
    <>
      <div className="wrap grid items-end gap-10 pt-12 lg:grid-cols-[1.2fr_1fr]">
        <div>
          <h1 className="text-[clamp(2.4rem,6vw,5rem)]">A shirt covered in answers</h1>
          <p className="mt-5 max-w-[58ch] text-lg">With a normal product you can only ask whether a preview looks right. With this shirt we know. Every square has a number, a color and a place, all computed from a version and a seed, so anyone can print the same shirt again.</p>
          <p className="mt-3 text-soft">Shirt version {SHIRT_VERSION}, seed {createDesign("blocks").seed}.</p>
        </div>
      </div>

      <ul className="wrap mt-14 grid gap-x-8 gap-y-14 sm:grid-cols-2 lg:grid-cols-4">
        {KINDS.map(({ id, text }) => (
          <li key={id} className="flex flex-col">
            <div className="aspect-[13/14] bg-studio/60 p-4"><Drawing garment={id} title={`${NAME[id]} test shirt, laid flat`} /></div>
            <h2 className="mt-4 text-2xl">{NAME[id]}</h2>
            <p className="mt-2 grow text-soft">{text}</p>
            <p className="mt-2 flex gap-5">
              <a className="inline-flex min-h-11 items-center underline" href={`/api/shirt?design=${id}&format=svg&download=1`} download>Picture (SVG)<span className="sr-only"> of the {NAME[id]} shirt</span></a>
              <a className="inline-flex min-h-11 items-center underline" href={`/api/shirt?design=${id}&format=json&download=1`} download>Answers (JSON)<span className="sr-only"> for the {NAME[id]} shirt</span></a>
            </p>
          </li>
        ))}
      </ul>

      <section className="mt-24 bg-sheet py-20" aria-labelledby="tougher">
        <div className="wrap">
          <h2 id="tougher" className="max-w-[20ch] text-[clamp(2rem,4vw,3.4rem)]">Big blocks survive a bad picture best</h2>
          <p className="mt-5 max-w-[62ch] text-lg">Try-on engines soften detail. So we softened honest pictures on purpose and counted how many of our eight checks each design could still answer, on {designs.people} drawn people. Big blocks led every round.</p>
          <div className="mt-10 grid gap-12 lg:grid-cols-[1fr_1.15fr]">
            <ul className="grid grid-cols-3 content-start gap-2">
              {RANKED.map((id) => (
                <li key={id}>
                  <Image src={`/sample/design-${id}.jpg`} alt={`Simulated soft picture of the ${NAME[id]} shirt on Mannequin 2`} width={768} height={1152} sizes="(min-width: 1024px) 15vw, 30vw" className="aspect-[3/5] w-full object-cover object-[50%_38%]" />
                  <p className="mt-2 font-semibold leading-tight">{NAME[id]}</p>
                </li>
              ))}
              <li className="col-span-3 text-sm text-soft">Simulated try-ons at the setting we call soft. No fibs in these.</li>
            </ul>
            <div>
              <table className="w-full text-left tabular-nums">
                <caption className="mb-3 text-left font-semibold">Checks we could still answer</caption>
                <thead><tr className="border-b-2 border-ink"><th scope="col" className="py-2 font-semibold">Picture</th>{RANKED.map((id) => <th key={id} scope="col" className="py-2 pl-3 font-semibold">{NAME[id]}</th>)}</tr></thead>
                <tbody>
                  {designs.levels.map((level) => (
                    <tr key={level.name} className="border-b border-line">
                      <th scope="row" className="py-3 pr-2 font-normal">{level.name}</th>
                      {RANKED.map((id) => {
                        const s = level.scores.find((x) => x.designId === id)!;
                        return (
                          <td key={id} className="py-3 pl-3">
                            <span className={id === level.best ? "font-bold" : ""}>{pct(s.checksAnswered)}</span>
                            <span aria-hidden="true" className="mt-1 block h-2 rounded-full bg-[#e7e2d6]"><span className={`block h-2 rounded-full ${id === level.best ? "bg-ink" : "bg-[#8d8798]"}`} style={{ width: pct(s.checksAnswered) }} /></span>
                          </td>
                        );
                      })}
                    </tr>
                  ))}
                </tbody>
              </table>
              <p className="mt-5 max-w-[58ch]">Stripes also cried wolf on soft pictures: {designs.levels[2]!.scores.find((s) => s.designId === "stripes")!.falseAlarms} false alarms in {designs.people} at soft and {designs.levels[3]!.scores.find((s) => s.designId === "stripes")!.falseAlarms} in {designs.people} at very soft. The two square designs raised none.</p>
              <p className="mt-3 max-w-[58ch] text-soft">All of this is simulated. The first real test puts the same three designs through Clothsy on two people, and the winner there is the one we use.</p>
            </div>
          </div>
          <Link href="/audits/sample-update/shirt/m4" className="btn mt-12">See the shirt catch a fib</Link>
        </div>
      </section>
    </>
  );
}
