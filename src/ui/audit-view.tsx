"use client";
/** The heart of the shop workflow: every product on every person, what changed since last time, and what to do. */
import Image from "next/image";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useMemo, useState, type ReactNode } from "react";
import { capturedBetween, compare, leadRun, matrix, progress, shirtRun, speed, verdictCounts, type CellDrift, type MatrixCell } from "@/core/audit";
import { VERDICT_LABEL, VERDICTS, type Audit, type Verdict } from "@/core/domain";
import { personInfo } from "@/core/people";
import { isBuiltIn, photoUrl, pictureUrl } from "@/sample/urls";
import { ApiErrorSchema, AuditReplySchema } from "@/shared/api";
import { pictureLabel, when } from "./bits";
import { DriftIcon, VerdictIcon } from "./icons";
import { useSampleOverrides } from "./overrides";

export interface ProductLabel { id: string; name: string; drawing: ReactNode }

const SHORT: Record<Verdict, string> = { safe: "Safe", warn: "Warning", check: "By hand" };
const seconds = (ms: number): string => `${(ms / 1000).toFixed(1)} s`;

export function AuditView({ audit: loaded, baseline, products, canEdit }: { canEdit: boolean; audit: Audit; baseline: Audit | null; products: readonly ProductLabel[] }) {
  const sample = isBuiltIn(loaded.id);
  const { audit: live, problem, resume, replace } = useAdvancing(loaded);
  const { overrides } = useSampleOverrides(loaded.id, sample);
  const audit = useMemo(() => (sample ? { ...live, overrides } : live), [live, overrides, sample]);
  const [only, setOnly] = useState<Verdict | null>(null);

  const cells = matrix(audit);
  const counts = verdictCounts(cells);
  const state = progress(audit);
  const made = capturedBetween(audit);
  const drifts = useMemo(() => (baseline ? compare(baseline, audit) : []), [baseline, audit]);
  const nameOf = (id: string): string => products.find((p) => p.id === id)?.name ?? id;

  return (
    <>
      <div className="wrap pt-10">
        <div className="flex flex-wrap items-center gap-3">
          <span className="stamp">{audit.mode === "simulated" ? "Simulated" : audit.mode === "replay" ? "Saved Clothsy results" : "Live Clothsy results"}</span>
          {sample && made ? null : <span className="text-[0.95rem] text-soft">{sample ? "Sample date" : "Checked"} {when(audit.createdAt)}</span>}
        </div>
        <h1 className="mt-3 text-[clamp(2.1rem,4.6vw,3.8rem)]">{audit.name}</h1>
        {made ? <p className="mt-3 max-w-[68ch] text-soft">Clothsy made these pictures {when(made.from) === when(made.to) ? `on ${when(made.from)}` : `between ${when(made.from)} and ${when(made.to)}`}. We saved them unchanged.</p> : null}
        {sample && made ? <p className="mt-2 max-w-[68ch] text-soft">We set some of our limits after looking at these same pictures. So this shows what the checker does, not how often it is right.</p> : null}
        {audit.mode === "simulated" ? (
          <p className="mt-3 max-w-[68ch] text-soft">Our own simulator drew these pictures and we planted the fibs. This shows how a check works. It is not a result about Clothsy.</p>
        ) : null}

        {state.waiting > 0 || problem ? <ProgressLine state={state} problem={problem} resume={resume} /> : null}

        {state.waiting === 0 && state.failed > 0 ? <FailedTries audit={audit} canEdit={canEdit} onRetry={replace} /> : null}

        <div className="no-print mt-8 flex flex-wrap items-center gap-2" role="group" aria-label="Show only one verdict">
          <FilterButton active={only === null} onClick={() => setOnly(null)}>All {cells.length} previews</FilterButton>
          {VERDICTS.map((v) => (
            <FilterButton key={v} active={only === v} onClick={() => setOnly(only === v ? null : v)}>
              <VerdictIcon verdict={v} /> {counts[v]} {VERDICT_LABEL[v].toLowerCase()}
            </FilterButton>
          ))}
        </div>
      </div>

      {baseline ? <DriftList drifts={drifts} audit={audit} baseline={baseline} nameOf={nameOf} /> : null}

      <section className="wrap mt-12" aria-labelledby="grid">
        <h2 id="grid" className="text-3xl">Every product on every person</h2>
        <div className="relative mt-6 overflow-x-auto pb-3">
          <table className="w-full table-fixed border-collapse" style={{ minWidth: `${8 + audit.personIds.length * 9.6}rem`, maxWidth: `${11 + audit.personIds.length * 15}rem` }}>
            <caption className="sr-only">Verdict for each product on each person. Open a cell for the evidence.</caption>
            <thead>
              <tr>
                <td className="w-32 md:w-44" />
                {audit.personIds.map((id) => (
                  <th key={id} scope="col" className="px-1.5 pb-3 text-left align-bottom font-normal">
                    <Image src={photoUrl(id)} unoptimized={personInfo(id).kind === "upload"} alt="" width={96} height={144} className="mb-2 h-16 w-12 object-cover object-[50%_18%]" />
                    <span className="block font-semibold leading-tight">{personInfo(id).name}</span>
                    <span className="text-sm text-soft">{personInfo(id).label}</span>
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              <tr className="border-t-2 border-ink">
                <th scope="row" className="sticky left-0 z-10 bg-paper py-3 pr-4 text-left align-top font-semibold">
                  Test shirt
                  <span className="block text-sm font-normal text-soft">The ruler for this person</span>
                </th>
                {audit.personIds.map((id) => <ShirtCell key={id} audit={audit} personId={id} />)}
              </tr>
              {products.map((p) => (
                <tr key={p.id} className="border-t border-line">
                  <th scope="row" className="sticky left-0 z-10 bg-paper py-3 pr-4 text-left align-top font-semibold">
                    <span className="mb-1 block h-20 w-20">{p.drawing}</span>
                    {p.name}
                  </th>
                  {cells.filter((c) => c.productId === p.id).map((c) => (
                    <ProductCell key={c.key} audit={audit} cell={c} name={p.name} faded={only !== null && c.final !== only} drift={drifts.find((d) => d.key === c.key && (d.drift === "worse" || d.drift === "better")) ?? null} />
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>

      <section className="wrap mt-14 grid gap-10 border-t-2 border-ink pt-8 md:grid-cols-2">
        <Speed audit={audit} />
        <Take audit={audit} sample={sample} canEdit={canEdit} />
      </section>
    </>
  );
}

// ------------------------------------------------------------------ running audits
type Reply = { audit: Audit } | { problem: string; wait: number | null };
async function advance(id: string): Promise<Reply> {
  const response = await fetch(`/api/audits/${id}/advance`, { method: "POST" });
  const body: unknown = await response.json().catch(() => null);
  if (response.ok) {
    const reply = AuditReplySchema.safeParse(body);
    if (reply.success) return reply.data;
  }
  const error = ApiErrorSchema.safeParse(body);
  return { problem: error.success ? error.data.error.message : "The check stopped. Your finished results are safe.", wait: error.success ? (error.data.error.retryAfter ?? null) : null };
}

/** Drives a long audit with short requests. Closing the tab pauses it, opening it again carries on. */
function useAdvancing(loaded: Audit): { audit: Audit; problem: string | null; resume: () => void; replace: (audit: Audit) => void } {
  const [audit, setAudit] = useState(loaded);
  const [problem, setProblem] = useState<string | null>(null);
  const waiting = audit.runs.some((r) => r.state.status === "queued" || r.state.status === "running");
  useEffect(() => {
    if (!waiting || problem) return;
    let stopped = false;
    const timer = setTimeout(() => {
      advance(audit.id).then(
        (reply) => {
          if (stopped) return;
          if ("audit" in reply) setAudit(reply.audit);
          else setProblem(reply.problem);
        },
        () => { if (!stopped) setProblem("We lost the connection. Your finished results are safe."); },
      );
    }, 400);
    return () => { stopped = true; clearTimeout(timer); };
  }, [audit, waiting, problem]);
  return { audit, problem, resume: () => setProblem(null), replace: setAudit };
}

function ProgressLine({ state, problem, resume }: { state: ReturnType<typeof progress>; problem: string | null; resume: () => void }) {
  const finished = state.done + state.failed;
  return (
    <div className="mt-6 max-w-2xl border-l-4 border-tape pl-4" aria-live="polite">
      <p className="font-semibold tabular-nums">{problem ?? `Dressing and checking: ${finished} of ${state.total} pictures done.`}</p>
      <progress className="mt-2 h-3 w-full accent-ink" max={state.total} value={finished} aria-label="Pictures done" />
      {problem ? <button type="button" className="btn btn-small mt-3" onClick={resume}>Carry on</button> : null}
    </div>
  );
}

/** Says how many pictures never arrived, and offers another go when that can help. */
function FailedTries({ audit, canEdit, onRetry }: { audit: Audit; canEdit: boolean; onRetry: (audit: Audit) => void }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const failed = audit.runs.filter((r) => r.state.status === "failed");
  const again = failed.filter((r) => r.state.status === "failed" && r.state.failure.retryable);
  const retry = async (): Promise<void> => {
    setBusy(true);
    setError(null);
    let last: Audit | null = null;
    for (const run of again) {
      const response = await fetch(`/api/audits/${audit.id}/runs/${encodeURIComponent(run.id)}/retry`, { method: "POST" }).catch(() => null);
      const body: unknown = await response?.json().catch(() => null);
      const reply = AuditReplySchema.safeParse(body);
      if (!reply.success) {
        const problem = ApiErrorSchema.safeParse(body);
        setError(problem.success ? problem.data.error.message : "We could not start them again. Try again in a moment.");
        break;
      }
      last = reply.data.audit;
    }
    setBusy(false);
    if (last) onRetry(last);
  };
  return (
    <div className="mt-6 max-w-2xl border-l-4 border-tape pl-4">
      <p className="font-semibold">{failed.length} {failed.length === 1 ? "picture" : "pictures"} never arrived. We count that as &ldquo;could not check&rdquo;, not as a pass.</p>
      {again.length === 0 ? null : audit.mode === "live" ? (
        <p className="mt-1 text-soft">Run the same live-check command again. It picks up the {again.length} that can be tried again and shows the price first.</p>
      ) : canEdit ? (
        <button type="button" className="btn btn-small no-print mt-3" disabled={busy} onClick={retry}>{busy ? "Starting" : `Try ${again.length === 1 ? "it" : `${again.length} of them`} again`}</button>
      ) : null}
      {error ? <p role="alert" className="mt-2 text-scorch-ink">{error}</p> : null}
    </div>
  );
}

// ------------------------------------------------------------------ pieces
const FilterButton = ({ active, onClick, children }: { active: boolean; onClick: () => void; children: ReactNode }) => (
  <button type="button" aria-pressed={active} onClick={onClick} className={`inline-flex min-h-11 items-center gap-2 border-2 px-3.5 py-1 font-semibold tabular-nums ${active ? "border-ink bg-ink text-sheet" : "border-line bg-sheet hover:border-ink"}`}>{children}</button>
);

function DriftList({ drifts, audit, baseline, nameOf }: { drifts: readonly CellDrift[]; audit: Audit; baseline: Audit; nameOf: (id: string) => string }) {
  const worse = drifts.filter((d) => d.drift === "worse");
  const better = drifts.filter((d) => d.drift === "better");
  const count = (drift: CellDrift["drift"]): number => drifts.filter((d) => d.drift === drift).length;
  const [same, waiting, added, gone, lost] = [count("same"), count("waiting"), count("new"), count("gone"), count("no-picture")];
  const compared = worse.length + better.length + same;
  const changed = worse.length + better.length > 0;
  // Pairs we could not compare are always named, so a small recheck never looks like a full one.
  const rest = [
    waiting ? `${waiting} not finished yet.` : "", added ? `${added} new, with nothing to compare.` : "", gone ? `${gone} from the last check not checked this time.` : "",
    lost ? `${lost} could not be compared, because a picture never arrived.` : "",
  ].filter(Boolean).join(" ");
  const picture = (from: Audit, d: CellDrift): string | null => {
    const c = matrix(from).find((m) => m.key === d.key);
    const run = c ? leadRun(from, c) : null;
    return run ? pictureUrl(from.id, run.state.image) : null;
  };
  return (
    <section className="wrap mt-12" aria-labelledby="drift">
      <h2 id="drift" className="text-3xl">{changed ? "What changed since the last check" : waiting ? "Comparing with the last check" : compared ? "Nothing changed in what we compared" : "Nothing to compare yet"}</h2>
      <p className="mt-2 max-w-[68ch] text-soft">
        Compared with <Link className="underline" href={`/audits/${baseline.id}`}>{baseline.name}</Link>{isBuiltIn(audit.id) ? ", sample date " : ", checked "}{when(baseline.createdAt)}.{" "}
        {compared} {compared === 1 ? "preview" : "previews"} compared: {worse.length} got worse, {better.length} got better, {same} stayed the same. {rest}
      </p>
      <ul className="mt-6 grid gap-x-8 gap-y-8 sm:grid-cols-2 xl:grid-cols-3">
        {[...worse, ...better].map((d) => {
          const [was, now] = [picture(baseline, d), picture(audit, d)];
          const reason = matrix(audit).find((c) => c.key === d.key)?.decision?.reason;
          return (
            <li key={d.key}>
              <Link href={`/audits/${audit.id}/${d.productId}/${d.personId}`} className="group block no-underline">
                <span className="grid grid-cols-2 gap-1">
                  {[{ src: was, word: "Before" }, { src: now, word: "Now" }].map(({ src, word }) => (
                    <span key={word} className="relative block aspect-[4/5] overflow-hidden bg-sheet">
                      {src ? <Image src={src} alt={`${word}: ${pictureLabel(audit.mode).toLowerCase()} of the ${nameOf(d.productId)}`} fill loading="eager" sizes="(min-width: 1280px) 200px, 45vw" className="object-cover object-[50%_35%]" /> : null}
                      <span className="stamp absolute left-2 top-2">{word}</span>
                    </span>
                  ))}
                </span>
                <span className={`mt-3 flex items-center gap-2 font-semibold ${d.drift === "worse" ? "text-scorch-ink" : "text-calm"}`}><DriftIcon drift={d.drift} />{d.drift === "worse" ? "Worse" : "Better"}: {nameOf(d.productId)} on {personInfo(d.personId).name}</span>
                <span className="block group-hover:underline">{reason}</span>
                <span className="block text-[0.95rem] text-soft">Was “{d.before ? VERDICT_LABEL[d.before] : "not checked"}”, now “{d.after ? VERDICT_LABEL[d.after] : "not checked"}”.</span>
              </Link>
            </li>
          );
        })}
      </ul>
    </section>
  );
}

function ShirtCell({ audit, personId }: { audit: Audit; personId: string }) {
  const run = shirtRun(audit, personId);
  if (!run) return <td className="px-1.5 py-3 align-top text-soft">{audit.runs.some((r) => r.personId === personId && r.garment.kind === "test-shirt" && r.state.status === "failed") ? "Failed" : "Waiting"}</td>;
  const findings = run.state.reading.findings;
  const changed = findings.filter((f) => f.outcome === "changed").length;
  const unchecked = findings.filter((f) => f.outcome === "unchecked").length;
  return (
    <td className="px-1.5 py-3 align-top">
      <Link href={`/audits/${audit.id}/shirt/${personId}`} className="group block no-underline">
        <Thumb src={pictureUrl(audit.id, run.state.image)} alt={`${pictureLabel(audit.mode)} of the test shirt on ${personInfo(personId).name}`} />
        <span className={`mt-2 block text-[0.95rem] font-semibold leading-snug group-hover:underline ${changed ? "text-scorch-ink" : "text-calm"}`}>
          {changed ? `${changed} of ${findings.length} checks found a fib` : unchecked ? `${findings.length - unchecked} of ${findings.length} checks passed` : "All checks passed"}
        </span>
      </Link>
    </td>
  );
}

const Thumb = ({ src, alt, hot = false }: { src: string; alt: string; hot?: boolean }) => (
  <span className={`relative block aspect-[4/5] overflow-hidden bg-sheet ${hot ? "outline-3 -outline-offset-3 outline-scorch" : ""}`}>
    <Image src={src} alt={alt} fill sizes="220px" className="object-cover object-[50%_35%]" />
  </span>
);

function ProductCell({ audit, cell, name, faded, drift }: { audit: Audit; cell: MatrixCell; name: string; faded: boolean; drift: CellDrift | null }) {
  const run = leadRun(audit, cell);
  const failed = cell.runs.find((r) => r.state.status === "failed");
  return (
    <td className={`px-1.5 py-3 align-top transition-opacity ${faded ? "opacity-20" : ""}`}>
      <Link href={`/audits/${audit.id}/${cell.productId}/${cell.personId}`} className="group block no-underline">
        <span className="sr-only">{name} on {personInfo(cell.personId).name}: </span>
        {run ? <Thumb src={pictureUrl(audit.id, run.state.image)} alt="" hot={drift?.drift === "worse"} /> : (
          <span className="grid aspect-[4/5] place-items-center bg-sheet p-3 text-center text-sm text-soft">{failed?.state.status === "failed" ? failed.state.failure.message : "Waiting"}</span>
        )}
        <span className={`tag tag-${cell.final ?? "wait"} mt-2 text-[0.92rem] group-hover:underline`}><VerdictIcon verdict={cell.final} />{cell.final ? SHORT[cell.final] : "Waiting"}</span>
        {drift ? <span className={`mt-1 flex items-center gap-1 text-sm font-semibold ${drift.drift === "worse" ? "text-scorch-ink" : "text-calm"}`}><DriftIcon drift={drift.drift} />{drift.drift === "worse" ? "Worse" : "Better"}</span> : null}
        {cell.override ? <span className="mt-1 block text-sm text-soft">Your decision</span> : null}
      </Link>
    </td>
  );
}

function Speed({ audit }: { audit: Audit }) {
  const time = speed(audit);
  return (
    <div>
      <h2 className="text-2xl">How long a try-on took</h2>
      {time ? (
        <>
          <dl className="mt-4 flex flex-wrap gap-x-10 gap-y-3 tabular-nums">
            {[["Usually", seconds(time.median)], ["Slowest", seconds(time.slowest)], ["Try-ons timed", String(time.samples)]].map(([k, v]) => (
              <div key={k}><dt className="text-[0.95rem] text-soft">{k}</dt><dd className="font-display text-3xl font-extrabold">{v}</dd></div>
            ))}
          </dl>
          <p className="mt-3 max-w-[52ch] text-[0.95rem] text-soft">{audit.mode === "simulated" ? "This is how long our simulator took to draw, not Clothsy’s speed. With real results this shows the wait your shoppers would have." : "Measured from our request to the finished picture. Usually means half were faster."}</p>
        </>
      ) : <p className="mt-3 text-soft">Nothing has finished yet.</p>}
    </div>
  );
}

function Take({ audit, sample, canEdit }: { audit: Audit; sample: boolean; canEdit: boolean }) {
  const router = useRouter();
  const [copied, setCopied] = useState(false);
  const [asking, setAsking] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const remove = async (): Promise<void> => {
    const response = await fetch(`/api/audits/${audit.id}`, { method: "DELETE" }).catch(() => null);
    if (response?.ok) router.push("/audits/new");
    else setError("We could not delete it. Try again in a moment.");
  };
  return (
    <div className="no-print">
      <h2 className="text-2xl">Take it with you</h2>
      <div className="mt-4 flex flex-wrap gap-2">
        <a className="btn btn-small" href={`/api/audits/${audit.id}/export?format=csv`}>Download CSV</a>
        <a className="btn btn-small btn-plain" href={`/api/audits/${audit.id}/export?format=json`}>Download JSON</a>
        <button type="button" className="btn btn-small btn-plain" onClick={() => window.print()}>Print report</button>
        <button type="button" className="btn btn-small btn-plain" onClick={() => navigator.clipboard.writeText(window.location.href).then(() => setCopied(true), () => setError("Copy the address from your browser’s address bar."))}>{copied ? "Link copied" : "Copy link"}</button>
      </div>
      <p className="mt-3 max-w-[52ch] text-[0.95rem] text-soft">{sample ? "Decisions you make here stay in this browser and are not part of the downloads." : canEdit ? "Anyone with the link can read this check. Only this browser can change decisions or delete it." : "You are reading a shared check. Only the browser that started it can change it."}</p>
      <div className="mt-5 flex flex-wrap gap-2">
        {audit.mode === "replay" ? null : <Link className="btn btn-small btn-plain" href={`/audits/new?after=${audit.id}`}>Check again and compare</Link>}
        {canEdit && !asking ? <button type="button" className="btn btn-small btn-plain" onClick={() => setAsking(true)}>Delete this check</button> : null}
      </div>
      {asking ? (
        <div className="mt-4 border-l-4 border-scorch pl-4">
          <p className="font-semibold">Delete this check and its pictures?</p>
          <p className="text-soft">You cannot get it back.</p>
          <div className="mt-3 flex gap-2"><button type="button" className="btn btn-small" onClick={remove}>Delete it</button><button type="button" className="btn btn-small btn-plain" onClick={() => setAsking(false)}>Keep it</button></div>
        </div>
      ) : null}
      {error ? <p role="alert" className="mt-3 text-scorch-ink">{error}</p> : null}
    </div>
  );
}
