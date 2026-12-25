"use client";
import Image from "next/image";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { personInfo } from "@/core/people";
import { photoUrl } from "@/sample/urls";
import { ApiErrorSchema, AuditReplySchema, type NewAuditInput } from "@/shared/api";
import { Hanging } from "./garment";
import { Tile } from "./tile";

export interface Choice { id: string; name: string }
/** What the replay pack holds. The dates are already formatted for people. */
export interface SavedResults { productIds: readonly string[]; personIds: readonly string[]; repeats: number; made: string }
type EngineChoice = "replay" | "first" | "update";

export function NewCheck({ products, people, baseline, saved, keepsForHours }: { keepsForHours: number | null; products: readonly Choice[]; people: readonly string[]; baseline: { id: string; name: string; productIds: readonly string[]; personIds: readonly string[] } | null; saved: SavedResults | null }) {
  const router = useRouter();
  const firstProducts = baseline?.productIds ?? products.slice(0, 3).map((p) => p.id);
  const firstPeople = baseline?.personIds ?? people.slice(0, 3);
  const [name, setName] = useState(baseline ? "Recheck after the update" : "My first check");
  const [chosen, setChosen] = useState<readonly string[]>(firstProducts);
  const [who, setWho] = useState<readonly string[]>(firstPeople);
  const [engine, setEngine] = useState<EngineChoice>(baseline ? "update" : "first");
  const [repeats, setRepeats] = useState(1);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const toggle = (list: readonly string[], id: string): readonly string[] => (list.includes(id) ? list.filter((x) => x !== id) : [...list, id]);
  // Saved results can only play back what was bought, so the lists shrink to the pack.
  const pack = engine === "replay" ? saved : null;
  const shownProducts = pack ? products.filter((p) => pack.productIds.includes(p.id)) : products;
  const shownPeople = pack ? pack.personIds : people;
  const tries = pack ? Array.from({ length: pack.repeats }, (_, i) => i + 1) : [1, 2, 3];
  // The pack has no plain white shirt, so a replay adds only the test shirt per person.
  const pictures = who.length * ((pack ? 1 : 2) + chosen.length * repeats);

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
    if (chosen.length === 0 || who.length === 0) return setError("Pick at least one product and one person.");
    setBusy(true);
    setError(null);
    const fields = { name: name.trim() || "My check", productIds: shownProducts.filter((p) => chosen.includes(p.id)).map((p) => p.id), personIds: shownPeople.filter((p) => who.includes(p)), repeats, baselineId: baseline?.id ?? null };
    const input: NewAuditInput = engine === "replay" ? { ...fields, mode: "replay", control: false } : { ...fields, mode: "simulated", scenario: engine, control: true };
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
        <div className="mt-4 grid grid-cols-2 gap-3 sm:grid-cols-3">
          {shownProducts.map((p) => (
            <label key={p.id} className="choice p-3">
              <input type="checkbox" checked={chosen.includes(p.id)} onChange={() => setChosen(toggle(chosen, p.id))} />
              <span className="mx-auto block aspect-[3/4] w-[88%]"><Hanging product={p.id} sizes="(min-width: 64rem) 240px, 44vw" /></span>
              <span className="mt-2 block font-semibold leading-tight">{p.name}</span>
            </label>
          ))}
        </div>
      </fieldset>

      <fieldset>
        <legend className="small-heading">People</legend>
        <p className="mt-1 max-w-[62ch] text-soft">Pick people who look different from each other. An engine can be honest on one body and fib on the next.</p>
        <div className="mt-4 grid grid-cols-3 gap-3 sm:grid-cols-5">
          {shownPeople.map((id) => (
            <label key={id} className="choice p-[3px]">
              <input type="checkbox" checked={who.includes(id)} onChange={() => setWho(toggle(who, id))} />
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
          <p className="mt-2 max-w-[66ch] text-soft">Real Clothsy checks cost credits, so they start from the command line. It shows the price first, and nothing runs until you say yes.</p>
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
        <div aria-hidden="true" className="mb-4 mt-3 flex min-h-[5.6rem] flex-wrap content-start gap-1 text-[0.94rem]">
          {Array.from({ length: pictures }, (_, i) => <Tile key={i} ink={INKS[(i * 5 + Math.floor(i / 6)) % INKS.length]} className="tile-drop">{i + 1}</Tile>)}
        </div>
        {pack ? (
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
/** The dark blues and brights of the squares on the first page. */
const INKS = ["#5a24ee", "#ee1f8f", "#0d86c9", "#0c9a50", "#1d2650", "#3a4fb8"] as const;

const Radio = ({ checked, onChange, title, text }: { checked: boolean; onChange: () => void; title: string; text: string }) => (
  <label className="choice py-3.5 pl-5 pr-14"><input type="radio" name="engine" checked={checked} onChange={onChange} /><span className="block font-semibold">{title}</span>{text}</label>
);
