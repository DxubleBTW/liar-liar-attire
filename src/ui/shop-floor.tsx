"use client";
/** The made-up shop. Pick a person and the gate answers for all products at once. Each card then turns over, or stays. */
import Image from "next/image";
import Link from "next/link";
import { useCallback, useEffect, useRef, useState, ViewTransition } from "react";
import type { Verdict } from "@/core/domain";
import { personInfo } from "@/core/people";
import { photoUrl } from "@/sample/urls";
import { GateReplySchema, type GateReply } from "@/shared/api";
import { Hanging } from "./garment";
import { VerdictIcon } from "./icons";

export interface ShopItem { id: string; name: string; price: string }
type Answers = Readonly<Record<string, GateReply | null>>;
const VERDICT: Record<GateReply["show"], Verdict> = { preview: "safe", caption: "warn", photo: "check" };
const SAYS: Record<GateReply["show"], string> = { preview: "Try-on shown", caption: "Shown with a note", photo: "Held back" };

const ask = async (audit: string, product: string, person: string): Promise<GateReply | null> => {
  const response = await fetch(`/api/gate?${new URLSearchParams({ audit, product, person })}`).catch(() => null);
  return response?.ok ? (GateReplySchema.safeParse(await response.json().catch(() => null)).data ?? null) : null;
};
/** A card that turns must not show an empty back. */
const ready = (src: string): Promise<void> => new Promise((done) => { const img = new window.Image(); img.onload = img.onerror = () => done(); img.src = src; });

export function ShopFloor({ audit, items, people, children }: { audit: string; items: readonly ShopItem[]; people: readonly string[]; children: React.ReactNode }) {
  const [person, setPerson] = useState<string | null>(null);
  const [answers, setAnswers] = useState<{ person: string; by: Answers } | null>(null);
  const [failed, setFailed] = useState(false);
  const touched = useRef(false);
  const latest = useRef<string | null>(null);

  const choose = useCallback(async (id: string | null): Promise<void> => {
    latest.current = id;
    setPerson(id); setFailed(false);
    if (!id) return;
    const by = Object.fromEntries(await Promise.all(items.map(async (p) => {
      const reply = await ask(audit, p.id, id);
      if (reply?.image && reply.show !== "photo") await ready(reply.image);
      return [p.id, reply] as const;
    })));
    if (latest.current !== id) return;
    setFailed(Object.values(by).some((r) => r === null));
    setAnswers({ person: id, by });
  }, [audit, items]);

  // The shop shows once by itself what the buttons do.
  useEffect(() => {
    const first = setTimeout(() => { if (!touched.current) void choose(people[0]!); }, 1700);
    return () => clearTimeout(first);
  }, [choose, people]);

  const shown = person && answers?.person === person ? answers.by : null;
  const count = (show: GateReply["show"]): number => (shown ? Object.values(shown).filter((r) => r?.show === show).length : 0);
  const pick = (id: string | null): void => { touched.current = true; void choose(id); };

  return (
    <>
      <div className="wrap grid items-end gap-x-14 gap-y-6 pt-6 grid-cols-1 lg:grid-cols-[minmax(0,1.1fr)_minmax(0,1fr)] lg:pt-10">
        <div>{children}</div>
        <div>
          <p id="who" className="font-semibold">Dress the whole shop on</p>
          <div className="mt-3 flex flex-wrap gap-2" role="group" aria-labelledby="who">
            <button type="button" aria-pressed={person === null} onClick={() => pick(null)} className="pick">No one</button>
            {people.map((id) => (
              <button key={id} type="button" aria-pressed={person === id} onClick={() => pick(id)} className="pick py-1 pl-1">
                <Image src={photoUrl(id)} alt="" width={36} height={36} className="size-9 rounded-[7px] object-cover object-top" />{personInfo(id).name.replace("Person ", "")}<span className="sr-only">, {personInfo(id).name}</span>
              </button>
            ))}
          </div>
          <p aria-live="polite" className="mt-3 min-h-[3em] max-w-[52ch] text-soft">
            {!person ? "The gate decides what a shopper sees." : !shown ? "Asking the gate." : failed ? "The gate did not answer for every product. Those keep their normal photo."
              : `${personInfo(person).name}: ${count("preview")} shown, ${count("caption")} with a note, ${count("photo")} held back.`}
          </p>
        </div>
      </div>
      <ul className="wrap mt-8 grid grid-cols-2 gap-x-3 gap-y-10 sm:gap-x-6 lg:grid-cols-3 lg:gap-x-8 lg:gap-y-14">
        {items.map((p, i) => {
          const reply = shown?.[p.id] ?? null;
          const turned = reply !== null && reply.show !== "photo" && reply.image !== null;
          return (
            <li key={p.id}>
              <Link href={`/shop/${p.id}${person ? `?on=${person}` : ""}`} className="shop-card group block no-underline">
                <ViewTransition name={`product-${p.id}`} share="morph" default="none">
                  <span className="shop-flip" data-turned={turned} style={{ transitionDelay: `${i * 70}ms` }}>
                    <span className="shop-front"><span className="closet block h-full"><Hanging product={p.id} sizes="(min-width: 64rem) 400px, 46vw" early={i < 3} /></span></span>
                    <span className="shop-back">{turned ? (
                      <>
                        {/* A plain img: the gate serves this exact picture, and shops that copy the gate do the same. */}
                        {/* eslint-disable-next-line @next/next/no-img-element */}
                        <img src={reply.image!} alt={`${reply.label}: ${p.name} on ${personInfo(person!).name}`} className="size-full object-cover object-[50%_20%]" />
                        <span className="stamp absolute left-2.5 top-2.5">{reply.label}</span>
                        {reply.caption ? <span className="absolute inset-x-2.5 bottom-2.5 rounded-[9px] bg-night/85 px-3 py-2 text-base font-medium leading-snug max-sm:hidden">{reply.caption}</span> : null}
                      </>
                    ) : null}</span>
                  </span>
                </ViewTransition>
                <span className="mt-4 flex items-start justify-between gap-3">
                  <span><span className="block text-lg font-semibold leading-tight underline-offset-4 group-hover:underline">{p.name}</span><span className="mt-0.5 block tabular-nums text-soft">{p.price}</span></span>
                  {reply ? <span key={`${person}`} className="tag shrink-0 text-base max-sm:[&>span:last-child]:sr-only"><VerdictIcon verdict={VERDICT[reply.show]} className="tile-turn text-xl" /><span>{SAYS[reply.show]}</span></span> : null}
                </span>
              </Link>
            </li>
          );
        })}
      </ul>
    </>
  );
}
