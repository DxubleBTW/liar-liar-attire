"use client";
/** Our verdict, the reason, the next step, and the button that lets a person overrule us. */
import { useRouter } from "next/navigation";
import { useState } from "react";
import { cellKey, VERDICT_LABEL, VERDICTS, type Decision, type Override, type Verdict } from "@/core/domain";
import { isSampleId } from "@/sample/urls";
import { ApiErrorSchema } from "@/shared/api";
import { VerdictTag, when } from "./bits";
import { useSampleOverrides } from "./overrides";

const SHOPPER: Record<Verdict, string> = {
  safe: "Shoppers see the preview.",
  warn: "Shoppers see the preview with a caption.",
  check: "Shoppers see your normal product photo.",
};

export function DecisionPanel({ auditId, productId, personId, decision, saved, setAside, canEdit }: { auditId: string; productId: string; personId: string; decision: Decision; saved: Override | null; setAside: Override | null; canEdit: boolean }) {
  const sample = isSampleId(auditId);
  const key = cellKey(productId, personId);
  const local = useSampleOverrides(auditId, sample);
  const editable = sample || canEdit;
  const router = useRouter();
  const override = sample ? (local.overrides[key] ?? null) : saved;
  const [open, setOpen] = useState(false);
  const [choice, setChoice] = useState<Verdict>(decision.verdict === "check" ? "safe" : "check");
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const final = override?.verdict ?? decision.verdict;

  const send = async (next: { verdict: Verdict; note: string } | null): Promise<void> => {
    setError(null);
    if (next && next.note.trim().length < 3) return setError("Add a short reason, so the next person knows why.");
    if (sample) local.set(key, next ? { ...next, note: next.note.trim(), at: new Date().toISOString() } : null);
    else {
      setBusy(true);
      const response = await fetch(`/api/audits/${auditId}/overrides/${encodeURIComponent(key)}`, next ? { method: "PUT", headers: { "content-type": "application/json" }, body: JSON.stringify(next) } : { method: "DELETE" }).catch(() => null);
      setBusy(false);
      if (!response?.ok) {
        const problem = ApiErrorSchema.safeParse(await response?.json().catch(() => null));
        return setError(problem.success ? problem.data.error.message : "We could not save that. Try again in a moment.");
      }
      router.refresh();
    }
    setOpen(false);
    setNote("");
  };

  return (
    <div>
      <VerdictTag verdict={final} className="text-2xl" />
      {override ? (
        <div className="mt-4 border-l-4 border-violet pl-4">
          <p className="font-semibold">Decided by a person: {VERDICT_LABEL[override.verdict].toLowerCase()}</p>
          <p>&ldquo;{override.note}&rdquo;</p>
          <p className="text-[0.95rem] text-soft">{when(override.at)}. Our verdict was &ldquo;{VERDICT_LABEL[decision.verdict]}&rdquo;.</p>
          {editable ? <button type="button" disabled={busy} className="mt-2 min-h-11 font-semibold underline" onClick={() => send(null)}>Go back to our verdict</button> : null}
        </div>
      ) : null}
      {!override && setAside ? <p className="mt-4 border-l-4 border-tape pl-4">Someone approved this earlier (&ldquo;{setAside.note}&rdquo;, {when(setAside.at)}), but the picture is newer than that. Please look again.</p> : null}
      <p className="mt-5 text-xl font-semibold leading-snug">{decision.reason}</p>
      <dl className="mt-5 grid gap-4">
        <div><dt className="text-[0.95rem] text-soft">What to do</dt><dd>{decision.nextStep}</dd></div>
        <div>
          <dt className="text-[0.95rem] text-soft">What happens in the shop</dt>
          <dd>{SHOPPER[final]}{final === "warn" ? ` “${decision.shopperCaption ?? "AI preview. Details may differ from the real garment."}”` : ""}</dd>
        </div>
      </dl>

      {!editable ? <p className="no-print mt-6 border-t border-line pt-4 text-[0.95rem] text-soft">You are reading a shared check. Only the browser that started it can change a decision.</p> : !open ? <button type="button" className="btn btn-plain no-print mt-6" onClick={() => setOpen(true)}>{override ? "Change the decision" : "Decide differently"}</button> : (
        <form className="no-print mt-6 grid gap-4 border-2 border-ink bg-sheet p-5" onSubmit={(e) => { e.preventDefault(); void send({ verdict: choice, note }); }}>
          <fieldset>
            <legend className="font-semibold">Your verdict</legend>
            <div className="mt-2 grid gap-1">
              {VERDICTS.map((v) => (
                <label key={v} className="flex min-h-11 items-center gap-3"><input type="radio" name="verdict" className="size-5 accent-ink" checked={choice === v} onChange={() => setChoice(v)} />{VERDICT_LABEL[v]}</label>
              ))}
            </div>
          </fieldset>
          <label className="block font-semibold">Why?
            <textarea required minLength={3} maxLength={500} rows={3} value={note} onChange={(e) => setNote(e.target.value)} className="field mt-1 font-normal" aria-describedby="why-help" />
          </label>
          <p id="why-help" className="-mt-2 text-[0.95rem] text-soft">{sample ? "Saved in this browser only." : "Kept with this check and in the downloads."}</p>
          {error ? <p role="alert" className="text-scorch-ink">{error}</p> : null}
          <div className="flex gap-2"><button className="btn btn-small" disabled={busy}>Save decision</button><button type="button" className="btn btn-small btn-plain" onClick={() => { setOpen(false); setError(null); }}>Cancel</button></div>
        </form>
      )}
    </div>
  );
}
