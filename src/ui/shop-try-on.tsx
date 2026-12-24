"use client";
import Image from "next/image";
import Link from "next/link";
import { useCallback, useState, type ReactNode } from "react";
import { personInfo } from "@/core/people";
import { photoUrl } from "@/sample/urls";
import type { GateReply } from "@/shared/api";
import { TryOnGate } from "./try-on-gate";

const WHAT: Record<GateReply["show"], string> = {
  preview: "Safe to show, so the preview is out.",
  caption: "A small change, so the preview carries a caption.",
  photo: "Held back, so shoppers keep your product photo.",
};

export function ShopTryOn({ audit, product, name, price, blurb, people, drawing }: { audit: string; product: string; name: string; price: string; blurb: string; people: readonly string[]; drawing: ReactNode }) {
  const [person, setPerson] = useState<string | null>(null);
  const [reply, setReply] = useState<GateReply | null | undefined>(undefined);
  const hear = useCallback((r: GateReply | null) => setReply(r), []);
  const choose = (id: string | null): void => { setPerson(id); setReply(undefined); };

  return (
    <div className="grid gap-x-12 gap-y-8 lg:grid-cols-[minmax(0,1.15fr)_minmax(0,1fr)]">
      <div className="aspect-[4/5] max-h-[80svh] w-full overflow-hidden bg-sheet">
        {person ? <TryOnGate audit={audit} product={product} person={person} describe={`${name} on ${personInfo(person).name}`} onAnswer={hear}><div className="h-full p-10">{drawing}</div></TryOnGate> : <div className="h-full p-10">{drawing}</div>}
      </div>
      <div>
        <h1 className="text-[clamp(2rem,4vw,3.2rem)]">{name}</h1>
        <p className="mt-2 text-xl tabular-nums">{price}</p>
        <p className="mt-4 max-w-[46ch]">{blurb}</p>

        <fieldset className="mt-8">
          <legend className="font-semibold">See it on someone</legend>
          <div className="mt-3 flex flex-wrap gap-2">
            {people.map((id) => (
              <button key={id} type="button" aria-pressed={person === id} aria-label={`Show it on ${personInfo(id).name}`} onClick={() => choose(id)} className={`relative h-24 w-16 overflow-hidden border-[3px] ${person === id ? "border-violet" : "border-transparent hover:border-ink"}`}>
                <Image src={photoUrl(id)} alt="" fill sizes="64px" className="object-cover object-[50%_20%]" />
              </button>
            ))}
            <button type="button" aria-pressed={person === null} onClick={() => choose(null)} className={`h-24 border-[3px] bg-sheet px-4 font-semibold ${person === null ? "border-violet" : "border-transparent hover:border-ink"}`}>Product photo</button>
          </div>
        </fieldset>
        <button type="button" disabled className="btn mt-8 w-full max-w-sm" aria-describedby="pretend">Add to bag</button>
        <p id="pretend" className="mt-2 text-sm text-soft">Nothing is for sale. This shop is made up.</p>

        <aside className="mt-10 border-l-4 border-ink pl-5" aria-label="Behind the counter">
          <h2 className="text-xl">Behind the counter</h2>
          <div aria-live="polite">
            {person === null ? <p className="mt-1 text-soft">Pick a person. The gate then decides what a shopper sees, and this note tells you why. Shoppers never see this part.</p>
              : reply === undefined ? <p className="mt-1 text-soft">Asking the gate.</p>
                : reply === null ? <p className="mt-1">The gate did not answer, so the product photo stays. That is what it does when in doubt.</p>
                  : <><p className="mt-1 font-semibold">{WHAT[reply.show]}</p><p>{reply.reason}</p></>}
          </div>
          {person ? <Link href={`/audits/${audit}/${product}/${person}`} className="mt-1 inline-flex min-h-11 items-center underline">See the evidence</Link> : null}
        </aside>
      </div>
    </div>
  );
}
