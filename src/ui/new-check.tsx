"use client";
import Image from "next/image";
import { useRouter } from "next/navigation";
import { useState, useSyncExternalStore } from "react";
import { personInfo } from "@/core/people";
import { photoUrl } from "@/sample/urls";
import { ApiErrorSchema, AuditReplySchema, type NewAuditInput } from "@/shared/api";
import { Hanging } from "./garment";
import { Tile } from "./tile";

export interface Choice { id: string; name: string }
/** What the replay pack holds. The dates are already formatted for people. */
export interface SavedResults { productIds: readonly string[]; personIds: readonly string[]; repeats: number; made: string }
/** Real try-ons for a judge with the code. `left` is how many new pictures can still be bought right now. */
export interface JudgeOffer { people: readonly string[]; left: number }
type EngineChoice = "replay" | "first" | "update" | "live";

/** The judge link ends in #code=…, a part of the address that browsers never send to a server. Kept while the tab is open. */
let linked = "";
const codeInLink = (): string => (linked = /^#code=([\w-]{1,100})$/.exec(window.location.hash)?.[1] ?? linked);
const onNewLink = (changed: () => void): (() => void) => {
  window.addEventListener("hashchange", changed);
  return () => window.removeEventListener("hashchange", changed);
};

export function NewCheck({ products, people, baseline, saved, judge, keepsForHours }: { judge: JudgeOffer | null; keepsForHours: number | null; products: readonly Choice[]; people: readonly string[]; baseline: { id: string; name: string; productIds: readonly string[]; personIds: readonly string[] } | null; saved: SavedResults | null }) {
  const router = useRouter();
  const firstProducts = baseline?.productIds ?? products.slice(0, 3).map((p) => p.id);
  const firstPeople = baseline?.personIds ?? people.slice(0, 3);
  const [name, setName] = useState(baseline ? "Recheck after the update" : "My first check");
  const [chosen, setChosen] = useState<readonly string[]>(firstProducts);
  const [who, setWho] = useState<readonly string[]>(firstPeople);
  const fromLink = useSyncExternalStore(onNewLink, codeInLink, () => "");
  const [typed, setTyped] = useState<string | null>(null);
  const code = typed ?? fromLink;
  const [picked, setEngine] = useState<EngineChoice | null>(null);
  const engine = picked ?? (judge && fromLink ? "live" : baseline ? "update" : "first");
  const live = engine === "live" ? judge : null;
  // Real pictures cost a credit each, so a live check has its own small choice.
  const [liveProducts, setLiveProducts] = useState<readonly string[]>(products.slice(0, MOST_LIVE).map((p) => p.id));
  const [livePerson, setLivePerson] = useState(judge?.people[0] ?? "");
  const [onProducts, setOnProducts] = live ? [liveProducts, setLiveProducts] : [chosen, setChosen];
  const onPeople = live ? [livePerson] : who;
  const [repeats, setRepeats] = useState(1);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const toggle = (list: readonly string[], id: string): readonly string[] => (list.includes(id) ? list.filter((x) => x !== id) : [...list, id]);
  // Saved results can only play back what was bought, so the lists shrink to the pack.
  const pack = engine === "replay" ? saved : null;
  const shownProducts = pack ? products.filter((p) => pack.productIds.includes(p.id)) : products;
  const shownPeople = live ? live.people : pack ? pack.personIds : people;
  const tries = live ? [1] : pack ? Array.from({ length: pack.repeats }, (_, i) => i + 1) : [1, 2, 3];
  // The pack has no plain white shirt and a live check buys none, so those add only the test shirt per person.
  const pictures = onPeople.length * ((pack || live ? 1 : 2) + onProducts.length * (live ? 1 : repeats));

  const choose = (next: EngineChoice): void => {
    if (next === engine) return;
    if (next === "replay" && saved) {
      setChosen(saved.productIds);
      // NewAuditSchema takes at most 5 people, and a pack can hold more.
      setWho(saved.personIds.slice(0, MOST_PEOPLE));
      setRepeats((r) => Math.min(r, saved.repeats));
    } else if (engine === "replay") {
      setChosen(firstProducts);
      setWho(firstPeople);
    }
    setEngine(next);
  };

  const start = async (): Promise<void> => {
    if (onProducts.length === 0 || onPeople.length === 0) return setError("Pick at least one product and one person.");
    setBusy(true);
    setError(null);
    const pair = { name: name.trim() || "My check", productIds: shownProducts.filter((p) => onProducts.includes(p.id)).map((p) => p.id), personIds: shownPeople.filter((p) => onPeople.includes(p)) };
    const fields = { ...pair, repeats, baselineId: baseline?.id ?? null };
    const input: NewAuditInput = engine === "live" ? { ...pair, mode: "live", code } : engine === "replay" ? { ...fields, mode: "replay", control: false } : { ...fields, mode: "simulated", scenario: engine, control: true };
    const response = await fetch("/api/audits", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(input) }).catch(() => null);
    const body: unknown = await response?.json().catch(() => null);
    const reply = AuditReplySchema.safeParse(body);
    if (response?.ok && reply.success) return router.push(`/audits/${reply.data.audit.id}`);
    setBusy(false);
    const problem = ApiErrorSchema.safeParse(body);
    setError(problem.success ? problem.data.error.message : "We could not start the check. Look at your connection and try again.");
  };

  return (
    <form className="mt-10 grid items-start gap-x-14 gap-y-12 grid-cols-1 lg:grid-cols-[minmax(0,1fr)_minmax(0,22rem)] xl:grid-cols-[minmax(0,1fr)_minmax(0,25rem)]" onSubmit={(e) => { e.preventDefault(); void start(); }}>
      <div className="grid gap-14">
      <label className="block max-w-lg font-semibold">Name this check
        <input className="field mt-1 font-normal" name="check-name" autoComplete="off" value={name} maxLength={120} required onChange={(e) => setName(e.target.value)} />
      </label>

      <fieldset>
        <legend className="small-heading">Products</legend>
        {live ? <p className="mt-1 text-soft">Pick one or two. To swap, clear one first.</p> : null}
        <div className="mt-4 grid grid-cols-2 gap-3 sm:grid-cols-3">
          {shownProducts.map((p) => (
            <label key={p.id} className="choice p-3">
              <input type="checkbox" checked={onProducts.includes(p.id)} disabled={live !== null && onProducts.length >= MOST_LIVE && !onProducts.includes(p.id)} onChange={() => setOnProducts(toggle(onProducts, p.id))} />
              <span className="mx-auto block aspect-[3/4] w-[88%]"><Hanging product={p.id} sizes="(min-width: 64rem) 240px, 44vw" /></span>
              <span className="mt-2 block font-semibold leading-tight">{p.name}</span>
            </label>
          ))}
        </div>
      </fieldset>

      <fieldset>
        <legend className="small-heading">{live ? "Person" : "People"}</legend>
        <p className="mt-1 max-w-[62ch] text-soft">{live ? "Pick one. They wear the test shirt first, so we know how the engine treats them." : "Pick people who look different from each other. An engine can be honest on one body and fib on the next."}</p>
        <div className="mt-4 grid grid-cols-3 gap-3 sm:grid-cols-5">
          {shownPeople.map((id) => (
            <label key={id} className="choice p-[3px]">
              {live ? <input type="radio" name="person" checked={livePerson === id} onChange={() => setLivePerson(id)} /> : <input type="checkbox" checked={who.includes(id)} onChange={() => setWho(toggle(who, id))} />}
              <span className="relative block aspect-[4/5] overflow-clip rounded-[13px]"><Image src={photoUrl(id)} alt="" fill sizes="(min-width: 64rem) 260px, 48vw" className={`object-cover object-top ${personInfo(id).kind === "sent" ? "origin-[50%_61%] scale-[1.55]" : ""}`} /></span>
              <span className="block px-2 pb-2.5 pt-2 font-semibold leading-tight">{personInfo(id).name}</span>
            </label>
          ))}
        </div>
      </fieldset>

      <fieldset>
        <legend className="small-heading">Try-on engine</legend>
        <div className="mt-4 grid gap-2">
          {saved ? <Radio checked={engine === "replay"} onChange={() => choose("replay")} title="Saved Clothsy results" text={`Real try-ons we bought ${saved.made}. Playing them back is free.`} /> : null}
          <Radio checked={engine === "first"} onChange={() => choose("first")} title="Pretend engine 1" text="Mostly honest, with two fibs we planted." />
          <Radio checked={engine === "update"} onChange={() => choose("update")} title="Pretend engine 2" text="The same engine after a made-up update. One thing got fixed, others broke." />
          {judge ? <Radio checked={engine === "live"} onChange={() => choose("live")} title="Live Clothsy try-ons" text="New pictures, made while you wait. For judges with a code." /> : (
            <p className="mt-2 max-w-[66ch] text-soft">Real Clothsy checks cost credits, so they start from the command line. It shows the price first, and nothing runs until you say yes.</p>
          )}
          {live ? (
            <label className="mt-2 block max-w-xs font-semibold">Judge code
              <input className="field mt-1 font-normal" name="judge-code" autoComplete="off" autoCapitalize="characters" spellCheck={false} value={code} maxLength={100} required onChange={(e) => setTyped(e.target.value)} />
            </label>
          ) : null}
        </div>
      </fieldset>

      {tries.length > 1 ? (
        <label className="block max-w-xs font-semibold">Tries per product and person
          <select className="field mt-1 font-normal" value={repeats} onChange={(e) => setRepeats(Number(e.target.value))}>
            {tries.map((n) => <option key={n} value={n}>{TRIES[n - 1]}</option>)}
          </select>
        </label>
      ) : null}

      </div>
      <div className="box p-5 sm:p-6 lg:sticky lg:top-6">
        <p className="flex flex-wrap items-baseline gap-x-3 font-semibold"><span key={pictures} className="number big-turn">{pictures}</span>{pictures === 1 ? "picture" : "pictures"}</p>
        <div aria-hidden="true" className={`mb-4 mt-3 flex flex-wrap content-start gap-1 text-[0.94rem] ${live ? "" : "min-h-[5.6rem]"}`}>
          {Array.from({ length: pictures }, (_, i) => <Tile key={i} ink={INKS[(i * 5 + Math.floor(i / 6)) % INKS.length]} className="tile-drop">{i + 1}</Tile>)}
        </div>
        {live ? (
          <p aria-live="polite">Real Clothsy pictures: the test shirt first, then what you picked. This takes about a minute and uses up to {pictures} of our credits. {live.left} {live.left === 1 ? "is" : "are"} left for today. A picture made here before is shown again for free.</p>
        ) : pack ? (
          <p aria-live="polite">Saved Clothsy pictures, including the test shirt on each person. This takes a few seconds and costs nothing.</p>
        ) : (
          <p aria-live="polite">Simulated pictures. Each person also gets the test shirt and a plain white shirt. This takes about {Math.max(1, Math.round((pictures * 1.7) / 60))} {Math.round((pictures * 1.7) / 60) > 1 ? "minutes" : "minute"} and costs nothing.</p>
        )}
        {baseline ? <p className="mt-1 text-soft">We will compare it with {baseline.name}.</p> : null}
        {keepsForHours !== null ? <p className="mt-1 text-soft">On this public site your check disappears after {keepsForHours / 24} days. Download the results if you want to keep them.</p> : null}
        {error ? <p role="alert" className="mt-3 font-semibold text-bad-ink">{error}</p> : null}
        <button className="btn mt-5 w-full" disabled={busy}>{busy ? "Starting" : "Start the check"}</button>
      </div>
    </form>
  );
}

const TRIES = ["1 try", "2 tries, to see if they agree", "3 tries"] as const;
const MOST_PEOPLE = 5;
/** Products in one live check. NewAuditSchema takes no more. */
const MOST_LIVE = 2;
/** The dark blues and brights of the squares on the first page. */
const INKS = ["#5a24ee", "#ee1f8f", "#0d86c9", "#0c9a50", "#1d2650", "#3a4fb8"] as const;

const Radio = ({ checked, onChange, title, text }: { checked: boolean; onChange: () => void; title: string; text: string }) => (
  <label className="choice py-3.5 pl-5 pr-14"><input type="radio" name="engine" checked={checked} onChange={onChange} /><span className="block font-semibold">{title}</span>{text}</label>
);
