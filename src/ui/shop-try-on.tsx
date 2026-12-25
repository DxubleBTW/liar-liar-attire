"use client";
import Image from "next/image";
import Link from "next/link";
import { useCallback, useEffect, useState, ViewTransition } from "react";
import type { Verdict } from "@/core/domain";
import { personInfo } from "@/core/people";
import { photoUrl } from "@/sample/urls";
import type { GateReply } from "@/shared/api";
import { Hanging } from "./garment";
import { VerdictIcon } from "./icons";
import { TryOnGate } from "./try-on-gate";
import { useWipe } from "./wipe";

const WHAT: Record<GateReply["show"], { verdict: Verdict; says: string }> = {
  preview: { verdict: "safe", says: "Safe to show, so the preview is out." },
  caption: { verdict: "warn", says: "A small change, so the preview carries a note." },
  photo: { verdict: "check", says: "Held back, so shoppers keep your product photo." },
};

export function ShopTryOn({ audit, product, name, people, children }: { audit: string; product: string; name: string; people: readonly string[]; children: React.ReactNode }) {
  const [person, setPerson] = useState<string | null>(null);
  const [shown, setShown] = useState<string | null>(null);
  const [reply, setReply] = useState<GateReply | null | undefined>(undefined);
  const { change, squares } = useWipe();
  const hear = useCallback((r: GateReply | null) => setReply(r), []);
  const choose = useCallback((id: string | null): void => {
    setPerson(id);
    change(() => { setShown(id); setReply(undefined); });
  }, [change]);

  // The shop's first page links here with the person that was picked there.
  useEffect(() => {
    const wanted = new URLSearchParams(window.location.search).get("on");
    if (!wanted || !people.includes(wanted)) return;
    const first = setTimeout(() => choose(wanted), 700);
    return () => clearTimeout(first);
  }, [people, choose]);

  const hanging = <div className="mx-auto h-full max-w-md px-6 pb-2 pt-6"><Hanging product={product} alt={`${name}, product photo`} sizes="(min-width: 64rem) 448px, 80vw" /></div>;
  const settled = person === shown;

  return (
    <div className="grid items-start gap-x-14 gap-y-8 grid-cols-1 lg:grid-cols-[minmax(0,1.1fr)_minmax(0,1fr)]">
      <ViewTransition name={`product-${product}`} share="morph" default="none">
        <div className="relative aspect-[4/5] max-h-[84svh] w-full overflow-clip rounded-[20px] bg-[radial-gradient(58%_50%_at_50%_46%,var(--lamp),var(--night-dim))]">
          {shown ? <TryOnGate key={shown} audit={audit} product={product} person={shown} describe={`${name} on ${personInfo(shown).name}`} onAnswer={hear}>{hanging}</TryOnGate> : hanging}
          {squares}
        </div>
      </ViewTransition>
      <div>
        {children}

        <div className="mt-8">
          <p id="on" className="font-semibold">See it on someone</p>
          <div className="mt-3 flex flex-wrap gap-2" role="group" aria-labelledby="on">
            {people.map((id) => (
              <button key={id} type="button" aria-pressed={person === id} aria-label={`Show it on ${personInfo(id).name}`} onClick={() => choose(id)} className="choice h-28 w-[4.6rem] p-[3px]">
                <span className="relative block h-full overflow-clip rounded-[13px]"><Image src={photoUrl(id)} alt="" fill sizes="74px" className="object-cover object-top" /></span>
              </button>
            ))}
            <button type="button" aria-pressed={person === null} onClick={() => choose(null)} className="choice h-28 w-24 px-3 text-center font-semibold leading-tight">Product photo</button>
          </div>
        </div>
        <button type="button" disabled className="btn mt-7 w-full max-w-sm" aria-describedby="pretend">Add to bag</button>
        <p id="pretend" className="mt-2 text-base text-soft">Nothing is for sale. This shop is made up.</p>

        <aside className="box mt-8 min-h-[11.5rem]" aria-labelledby="counter">
          <h2 id="counter" className="small-heading">Behind the counter</h2>
          <div aria-live="polite" className="mt-3 max-w-[48ch]">
            {shown === null && settled ? <p>Pick a person. This note then says what the gate decided and why. Shoppers never see it.</p>
              : !settled || reply === undefined ? <p>Asking the gate.</p>
                : reply === null ? <p>The gate did not answer, so the product photo stays. That is what it does when in doubt.</p>
                  : <div className="flex gap-4"><VerdictIcon verdict={WHAT[reply.show].verdict} className="tile-turn mt-0.5 text-[1.9rem]" /><div><p className="font-semibold">{WHAT[reply.show].says}</p><p>{reply.reason}</p></div></div>}
          </div>
          {shown ? <Link href={`/audits/${audit}/${product}/${shown}`} className="mt-1 inline-flex min-h-11 items-center font-semibold underline">See the evidence</Link> : null}
        </aside>
      </div>
    </div>
  );
}
