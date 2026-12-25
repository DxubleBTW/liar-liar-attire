"use client";
import Image from "next/image";
import { useRouter } from "next/navigation";
import { useState, type ReactNode } from "react";
import { personInfo } from "@/core/people";
import { photoUrl } from "@/sample/urls";
import { ApiErrorSchema, AuditReplySchema, type NewAuditInput } from "@/shared/api";

export interface Choice { id: string; name: string; drawing: ReactNode }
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
    <form className="mt-10 grid gap-12" onSubmit={(e) => { e.preventDefault(); void start(); }}>
      <label className="block max-w-lg font-semibold">Name this check
        <input className="field mt-1 font-normal" value={name} maxLength={120} required onChange={(e) => setName(e.target.value)} />
      </label>

      <fieldset>
        <legend className="font-display text-2xl font-extrabold">Products</legend>
        <div className="mt-4 grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-6">
          {shownProducts.map((p) => (
            <label key={p.id} className={`relative block border-[3px] bg-sheet p-3 has-focus-visible:outline-3 has-focus-visible:outline-violet ${chosen.includes(p.id) ? "border-ink" : "border-transparent hover:border-line"}`}>
              <input type="checkbox" className="absolute left-3 top-3 size-5 accent-ink" checked={chosen.includes(p.id)} onChange={() => setChosen(toggle(chosen, p.id))} />
              <span className="block aspect-square p-2">{p.drawing}</span>
              <span className="mt-1 block font-semibold leading-tight">{p.name}</span>
            </label>
          ))}
        </div>
      </fieldset>

      <fieldset>
        <legend className="font-display text-2xl font-extrabold">People</legend>
        <p className="mt-1 max-w-[62ch] text-soft">Pick people who look different from each other. An engine that behaves on one body may fib on the next.</p>
        <div className="mt-4 grid grid-cols-3 gap-3 sm:grid-cols-5 lg:max-w-3xl">
          {shownPeople.map((id) => (
            <label key={id} className={`relative block border-[3px] has-focus-visible:outline-3 has-focus-visible:outline-violet ${who.includes(id) ? "border-ink" : "border-transparent hover:border-line"}`}>
              <input type="checkbox" className="absolute left-2 top-2 z-10 size-5 accent-ink" checked={who.includes(id)} onChange={() => setWho(toggle(who, id))} />
              <span className="relative block aspect-[2/3]"><Image src={photoUrl(id)} alt="" fill sizes="150px" className="object-cover" /></span>
              <span className="block bg-sheet px-1.5 py-1.5 text-[0.9rem] font-semibold leading-tight sm:px-2 sm:text-base">{personInfo(id).name}<span className="block text-sm font-normal text-soft">{personInfo(id).label}</span></span>
            </label>
          ))}
        </div>
      </fieldset>

      <fieldset className="max-w-2xl">
        <legend className="font-display text-2xl font-extrabold">Try-on engine</legend>
        <div className="mt-3 grid gap-1">
          {saved ? <Radio checked={engine === "replay"} onChange={() => choose("replay")} title="Saved Clothsy results" text={`Real try-ons we bought ${saved.made}. Playing them back is free.`} /> : null}
          <Radio checked={engine === "first"} onChange={() => choose("first")} title="Pretend engine 1" text="Mostly honest, with two fibs we planted." />
          <Radio checked={engine === "update"} onChange={() => choose("update")} title="Pretend engine 2" text="The same engine after a made-up update. One thing got fixed, others broke." />
          <div className="flex gap-3 py-2 text-soft"><span aria-hidden="true" className="mt-1 size-5 shrink-0 rounded-full border-2 border-line" /><p><span className="block font-semibold">Clothsy</span>Real checks cost credits, so they start from the command line, where the price is shown first and nothing runs until you say yes. See the readme.</p></div>
        </div>
      </fieldset>

      {tries.length > 1 ? (
        <label className="block max-w-xs font-semibold">Tries per product and person
          <select className="field mt-1 font-normal" value={repeats} onChange={(e) => setRepeats(Number(e.target.value))}>
            {tries.map((n) => <option key={n} value={n}>{TRIES[n - 1]}</option>)}
          </select>
        </label>
      ) : null}

      <div className="border-t-2 border-ink pt-6">
        {pack ? (
          <p aria-live="polite">{pictures} saved Clothsy pictures, including the test shirt on each person. This takes a few seconds and costs nothing.</p>
        ) : (
          <p aria-live="polite">{pictures} simulated pictures. Each person also gets the test shirt and a plain white shirt. This takes about {Math.max(1, Math.round((pictures * 1.7) / 60))} {Math.round((pictures * 1.7) / 60) > 1 ? "minutes" : "minute"} and costs nothing.</p>
        )}
        {baseline ? <p className="mt-1 text-soft">We will compare it with {baseline.name}.</p> : null}
        {keepsForHours !== null ? <p className="mt-1 text-soft">On this public site your check disappears after {keepsForHours / 24} days. Download the results if you want to keep them.</p> : null}
        {error ? <p role="alert" className="mt-3 font-semibold text-scorch-ink">{error}</p> : null}
        <button className="btn mt-5" disabled={busy}>{busy ? "Starting" : "Start the check"}</button>
      </div>
    </form>
  );
}

const TRIES = ["1 try", "2 tries, to see if they agree", "3 tries"] as const;
const MOST_PEOPLE = 5;

const Radio = ({ checked, onChange, title, text }: { checked: boolean; onChange: () => void; title: string; text: string }) => (
  <label className="flex gap-3 py-2"><input type="radio" name="engine" className="mt-1 size-5 shrink-0 accent-ink" checked={checked} onChange={onChange} /><span><span className="block font-semibold">{title}</span>{text}</span></label>
);
