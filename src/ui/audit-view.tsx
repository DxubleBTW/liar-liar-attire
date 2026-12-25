"use client";
/** The heart of the shop workflow: every product on every person, what changed since last time, and what to do. */
import Image from "next/image";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useMemo, useState, ViewTransition } from "react";
import { capturedBetween, compare, leadRun, matrix, progress, shirtRun, speed, verdictCounts, type CellDrift, type MatrixCell } from "@/core/audit";
import { VERDICT_LABEL, VERDICTS, type Audit, type Verdict } from "@/core/domain";
import { personInfo } from "@/core/people";
import { isBuiltIn, photoUrl, pictureUrl } from "@/sample/urls";
import { ApiErrorSchema, AuditReplySchema, isJudgeCheck } from "@/shared/api";
import { pictureLabel, span, when } from "./bits";
import { Hanging } from "./garment";
import { DriftIcon, OutcomeIcon, VerdictIcon } from "./icons";
import { morphName } from "./morph";
import { NECK_DOWN } from "./pictures";
import { useSampleOverrides } from "./overrides";
import { Title } from "./title";

export interface ProductLabel { id: string; name: string }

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
  /** With two or three people the table is narrow, so the rest of the page sits beside it. */
  const few = audit.personIds.length <= 3;
  const nameOf = (id: string): string => products.find((p) => p.id === id)?.name ?? id;

  return (
    <>
      <div className="wrap grid items-end gap-x-14 gap-y-6 pt-6 grid-cols-1 lg:grid-cols-[minmax(0,1.15fr)_minmax(0,1fr)] lg:pt-10">
        <Title long className="lg:col-span-2">{audit.name}</Title>
        <div className="lg:self-start">
          <p className="flex flex-wrap items-center gap-3">
            <span className="stamp">{audit.mode === "simulated" ? "Simulated" : audit.mode === "replay" ? "Saved Clothsy results" : "Live Clothsy results"}</span>
            {sample && made ? null : <span className="text-base text-soft">{sample ? "Sample date" : "Checked"} {when(audit.createdAt)}</span>}
          </p>
          {made ? <p className="mt-3 max-w-[60ch] text-soft">Clothsy made these pictures {span(made.from, made.to)}. We saved them unchanged.</p> : null}
          {sample && made ? <p className="mt-2 max-w-[60ch] text-soft">We set some of our limits after looking at these same pictures. So this shows what the checker does, not how often it is right.</p> : null}
          {audit.mode === "simulated" ? (
            <p className="mt-3 max-w-[60ch] text-soft">Our own simulator made these pictures and we planted the fibs. This shows how a check works. It is not a result about Clothsy.</p>
          ) : null}
        </div>
        <div>
          <p className="font-semibold">{cells.length} {cells.length === 1 ? "preview" : "previews"}. {only ? `Showing ${counts[only]}.` : "Pick a verdict to see only those."}</p>
          <div className="no-print mt-3 grid grid-cols-3 gap-2 sm:gap-3" role="group" aria-label="Show only one verdict">
            {VERDICTS.map((v) => (
              <button key={v} type="button" aria-pressed={only === v} onClick={() => setOnly(only === v ? null : v)} className="verdict-pick" data-dim={only !== null && only !== v}>
                <VerdictIcon verdict={v} className="tile-turn text-[1.9rem] sm:text-[2.3rem]" />
                <span className="number mt-3 block">{counts[v]}</span>
                <span className="mt-1 block font-semibold leading-tight">{VERDICT_LABEL[v]}</span>
              </button>
            ))}
          </div>
        </div>
      </div>
      <div className="wrap">
        {state.waiting > 0 || problem ? <ProgressLine audit={audit} state={state} problem={problem} resume={resume} /> : null}
        {state.waiting === 0 && state.failed > 0 ? <FailedTries audit={audit} canEdit={canEdit} onRetry={replace} /> : null}
      </div>

      {baseline ? <DriftList drifts={drifts} audit={audit} baseline={baseline} nameOf={nameOf} /> : null}

      <div className={few ? "wrap mt-20 grid items-start gap-x-14 gap-y-14 lg:mt-28 grid-cols-1 lg:grid-cols-[minmax(0,1fr)_minmax(0,20rem)] xl:grid-cols-[minmax(0,1fr)_minmax(0,25rem)]" : "wrap mt-20 lg:mt-28"}>
      <section aria-labelledby="grid" className="min-w-0">
        <div className="flex flex-wrap items-end justify-between gap-x-14 gap-y-3">
          <h2 id="grid" className="heading">Every product on every person</h2>
          {only ? <button type="button" className="min-h-11 font-semibold underline" onClick={() => setOnly(null)}>Show all {cells.length} again</button> : <p className="text-soft">Open a picture for the evidence.</p>}
        </div>
        <div className="relative mt-6 overflow-x-auto rounded-[20px] bg-raised p-3 pb-4 sm:p-5">
          <table className="w-full table-fixed border-collapse" style={{ minWidth: `${8 + audit.personIds.length * 9.6}rem`, maxWidth: `${11 + audit.personIds.length * Math.max(15, 28 - 3 * audit.personIds.length)}rem` }}>
            <caption className="sr-only">Verdict for each product on each person. Open a cell for the evidence.</caption>
            <thead>
              <tr>
                <td className="w-32 md:w-44" />
                {audit.personIds.map((id) => (
                  <th key={id} scope="col" className="px-1.5 pb-3 text-left align-bottom font-normal">
                    <span className="mb-2 block h-20 w-16 overflow-clip rounded-[10px]"><Image src={photoUrl(id)} unoptimized={personInfo(id).kind === "upload"} alt="" width={128} height={160} className={`size-full ${personInfo(id).kind === "sent" ? NECK_DOWN : "object-cover object-top"}`} /></span>
                    <span className="block font-semibold leading-tight">{personInfo(id).name}</span>
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              <tr className="border-t-2 border-soft">
                <th scope="row" className="sticky left-0 z-10 bg-solid py-3 pr-4 text-left align-top font-semibold max-md:-left-3 max-md:pl-3 md:bg-transparent">
                  Test shirt
                  <span className="block text-sm font-normal text-soft">The ruler for this person</span>
                </th>
                {audit.personIds.map((id) => <ShirtCell key={id} audit={audit} personId={id} />)}
              </tr>
              {products.map((p) => (
                <tr key={p.id} className="border-t border-line">
                  <th scope="row" className="sticky left-0 z-10 bg-solid py-3 pr-4 text-left align-top font-semibold max-md:-left-3 max-md:pl-3 md:bg-transparent">
                    <span className="-ml-2 mb-1 block h-28 w-[4.7rem]"><Hanging product={p.id} sizes="75px" /></span>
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

      <div className={few ? "grid gap-12 lg:sticky lg:top-8" : "mt-16 grid gap-x-14 gap-y-12 md:grid-cols-2"}>
        <Speed audit={audit} />
        <Take audit={audit} sample={sample} canEdit={canEdit} />
      </div>
      </div>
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
  // Clothsy counts how often we ask, so while it works we look every three seconds.
  const pause = audit.mode === "live" && audit.runs.some((r) => r.state.status === "running") ? 3_000 : 400;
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
    }, pause);
    return () => { stopped = true; clearTimeout(timer); };
  }, [audit, waiting, problem, pause]);
  return { audit, problem, resume: () => setProblem(null), replace: setAudit };
}

/** One square per picture. It turns over when the picture has been made and read. */
function ProgressLine({ audit, state, problem, resume }: { audit: Audit; state: ReturnType<typeof progress>; problem: string | null; resume: () => void }) {
  const finished = state.done + state.failed;
  return (
    <div className="box mt-10">
      <p className="font-semibold tabular-nums" aria-live="polite">{problem ?? `Dressing and checking: ${finished} of ${state.total} ${state.total === 1 ? "picture" : "pictures"} done.`}</p>
      {audit.mode === "live" && !problem ? <p className="mt-1 text-soft">Clothsy is making these now, test shirt first. The ones we bought took 15 to 26 seconds each.</p> : null}
      <progress className="sr-only" max={state.total} value={finished} aria-label="Pictures done" />
      <div aria-hidden="true" className="mt-4 flex flex-wrap gap-1.5 text-[1.1rem]">
        {audit.runs.map(({ id, state: { status } }) => <span key={`${id}-${status}`} className={status === "running" ? "tile-wait" : status === "queued" ? "opacity-60" : "tile-turn"}>{status === "done" ? <OutcomeIcon outcome="ok" /> : status === "failed" ? <OutcomeIcon outcome="changed" /> : <VerdictIcon verdict={null} />}</span>)}
      </div>
      {problem ? <button type="button" className="btn btn-small mt-4" onClick={resume}>Carry on</button> : null}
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
    <div className="box box-note mt-10 max-w-3xl">
      <p className="font-semibold">{failed.length} {failed.length === 1 ? "picture" : "pictures"} never arrived. We count that as &ldquo;could not check&rdquo;, not as a pass.</p>
      {again.length === 0 ? null : audit.mode === "live" && !isJudgeCheck(audit.id) ? (
        <p className="mt-1 text-soft">Run the same live-check command again. It picks up the {again.length} that can be tried again and shows the price first.</p>
      ) : canEdit ? (
        <button type="button" className="btn btn-small no-print mt-3" disabled={busy} onClick={retry}>{busy ? "Starting" : `Try ${again.length === 1 ? "it" : `${again.length} of them`} again`}</button>
      ) : null}
      {error ? <p role="alert" className="mt-2 text-bad-ink">{error}</p> : null}
    </div>
  );
}

// ------------------------------------------------------------------ pieces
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
    <section className="wrap mt-20 lg:mt-28" aria-labelledby="drift">
      <div className="grid items-end gap-x-14 gap-y-4 lg:grid-cols-2">
      <h2 id="drift" className="heading max-w-[24ch]">{changed ? "What changed since the last check" : waiting ? "Comparing with the last check" : compared ? "Nothing changed in what we compared" : "Nothing to compare yet"}</h2>
      <p className="max-w-[68ch] text-soft">
        Compared with <Link className="underline" href={`/audits/${baseline.id}`}>{baseline.name}</Link>{isBuiltIn(audit.id) ? ", sample date " : ", checked "}{when(baseline.createdAt)}.{" "}
        {compared} {compared === 1 ? "preview" : "previews"} compared: {worse.length} got worse, {better.length} got better, {same} stayed the same. {rest}
      </p>
      </div>
      <ul className="mt-8 grid gap-x-6 gap-y-10 sm:grid-cols-2 xl:grid-cols-4">
        {[...worse, ...better].map((d) => {
          const [was, now] = [picture(baseline, d), picture(audit, d)];
          const reason = matrix(audit).find((c) => c.key === d.key)?.decision?.reason;
          return (
            <li key={d.key} className="rise">
              <Link href={`/audits/${audit.id}/${d.productId}/${d.personId}`} className="group block no-underline">
                <span className="grid grid-cols-2 gap-1">
                  {[{ src: was, word: "Before" }, { src: now, word: "Now" }].map(({ src, word }) => (
                    <span key={word} className="relative block aspect-[4/5] overflow-clip rounded-[12px] bg-solid">
                      {src ? <Image src={src} alt={`${word}: ${pictureLabel(audit.mode).toLowerCase()} of the ${nameOf(d.productId)}`} fill loading="eager" sizes="(min-width: 1280px) 200px, 45vw" className="thumb object-cover object-top" /> : null}
                      <span className="stamp absolute left-2 top-2">{word}</span>
                    </span>
                  ))}
                </span>
                <span className={`mt-3 flex items-start gap-2 font-semibold [&>svg]:mt-1.5 [&>svg]:shrink-0 ${d.drift === "worse" ? "text-bad-ink" : "text-good-ink"}`}><DriftIcon drift={d.drift} /><span>{d.drift === "worse" ? "Worse" : "Better"}: {nameOf(d.productId)} on {personInfo(d.personId).name}</span></span>
                <span className="block group-hover:underline">{reason}</span>
                <span className="block text-base text-soft">Was “{d.before ? VERDICT_LABEL[d.before] : "not checked"}”, now “{d.after ? VERDICT_LABEL[d.after] : "not checked"}”.</span>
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
        <Thumb name={morphName(audit.id, "shirt", personId)} src={pictureUrl(audit.id, run.state.image)} alt={`${pictureLabel(audit.mode)} of the test shirt on ${personInfo(personId).name}`} whole={audit.mode !== "simulated"} />
        <span className={`mt-2.5 flex gap-2 text-base font-semibold leading-snug group-hover:underline ${changed ? "text-bad-ink" : "text-good-ink"}`}>
          <OutcomeIcon outcome={changed ? "changed" : "ok"} className="mt-px text-[0.95rem]" />{changed ? `${changed} of ${findings.length} checks found a fib` : unchecked ? `${findings.length - unchecked} of ${findings.length} checks passed` : "All checks passed"}
        </span>
      </Link>
    </td>
  );
}

const Thumb = ({ name, src, alt, whole, hot = false }: { name: string; src: string; alt: string; whole: boolean; hot?: boolean }) => (
  <ViewTransition name={name} share="morph" default="none">
    <span className={`relative block aspect-square overflow-clip rounded-[12px] bg-solid ${hot ? "outline-3 -outline-offset-3 outline-bad" : ""}`}>
      <span className="thumb absolute inset-0"><Image src={src} alt={alt} fill sizes={whole ? "(min-width: 64rem) 480px, 260px" : "(min-width: 64rem) 210px, 160px"} className={whole ? NECK_DOWN : "object-cover object-top"} /></span>
    </span>
  </ViewTransition>
);

function ProductCell({ audit, cell, name, faded, drift }: { audit: Audit; cell: MatrixCell; name: string; faded: boolean; drift: CellDrift | null }) {
  const run = leadRun(audit, cell);
  const failed = cell.runs.find((r) => r.state.status === "failed");
  return (
    <td className={`px-1.5 py-3 align-top transition-opacity duration-300 ${faded ? "opacity-15" : ""}`}>
      <Link href={`/audits/${audit.id}/${cell.productId}/${cell.personId}`} className="group block no-underline">
        <span className="sr-only">{name} on {personInfo(cell.personId).name}: </span>
        {run ? <Thumb name={morphName(audit.id, cell.productId, cell.personId)} src={pictureUrl(audit.id, run.state.image)} alt="" whole={audit.mode !== "simulated"} hot={drift?.drift === "worse"} /> : (
          <span className="grid aspect-square place-items-center rounded-[12px] bg-chip p-3 text-center text-sm text-soft">{failed?.state.status === "failed" ? failed.state.failure.message : "Waiting"}</span>
        )}
        <span className="tag mt-2.5 text-base group-hover:underline"><VerdictIcon verdict={cell.final} className="text-lg" />{cell.final ? SHORT[cell.final] : "Waiting"}</span>
        {drift ? <span className={`mt-1 flex items-center gap-1 text-sm font-semibold ${drift.drift === "worse" ? "text-bad-ink" : "text-good-ink"}`}><DriftIcon drift={drift.drift} />{drift.drift === "worse" ? "Worse" : "Better"}</span> : null}
        {cell.override ? <span className="mt-1 block text-sm text-soft">Your decision</span> : null}
      </Link>
    </td>
  );
}

function Speed({ audit }: { audit: Audit }) {
  const time = speed(audit);
  return (
    <div>
      <h2 className="small-heading">How long a try-on took</h2>
      {time ? (
        <>
          <dl className="mt-4 flex flex-wrap gap-x-10 gap-y-3 tabular-nums">
            {[["Usually", seconds(time.median)], ["Slowest", seconds(time.slowest)], ["Try-ons timed", String(time.samples)]].map(([k, v]) => (
              <div key={k}><dt className="text-base text-soft">{k}</dt><dd className="number">{v}</dd></div>
            ))}
          </dl>
          <p className="mt-3 max-w-[52ch] text-base text-soft">{audit.mode === "simulated" ? "This is how long our simulator took to draw, not Clothsy’s speed. With real results this shows the wait your shoppers would have." : "Measured from our request to the finished picture. Usually means half were faster."}</p>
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
      <h2 className="small-heading">Take it with you</h2>
      <div className="mt-4 flex flex-wrap gap-2">
        <a className="btn btn-small" href={`/api/audits/${audit.id}/export?format=csv`}>Download CSV</a>
        <a className="btn btn-small btn-plain" href={`/api/audits/${audit.id}/export?format=json`}>Download JSON</a>
        <button type="button" className="btn btn-small btn-plain" onClick={() => window.print()}>Print report</button>
        <button type="button" className="btn btn-small btn-plain" onClick={() => navigator.clipboard.writeText(window.location.href).then(() => setCopied(true), () => setError("Copy the address from your browser’s address bar."))}>{copied ? "Link copied" : "Copy link"}</button>
      </div>
      <p className="mt-3 max-w-[52ch] text-base text-soft">{sample ? "Decisions you make here stay in this browser and are not part of the downloads." : canEdit ? "Anyone with the link can read this check. Only this browser can change decisions or delete it." : "You are reading a shared check. Only the browser that started it can change it."}</p>
      <div className="mt-5 flex flex-wrap gap-2">
        {isJudgeCheck(audit.id) ? <Link className="btn btn-small btn-plain" href="/audits/new">Start another check</Link> : audit.mode === "replay" ? null : <Link className="btn btn-small btn-plain" href={`/audits/new?after=${audit.id}`}>Check again and compare</Link>}
        {canEdit && !asking ? <button type="button" className="btn btn-small btn-plain" onClick={() => setAsking(true)}>Delete this check</button> : null}
      </div>
      {asking ? (
        <div className="box box-bad mt-4">
          <p className="font-semibold">Delete this check and its pictures?</p>
          <p className="text-soft">You cannot get it back.</p>
          <div className="mt-3 flex gap-2"><button type="button" className="btn btn-small" onClick={remove}>Delete it</button><button type="button" className="btn btn-small btn-plain" onClick={() => setAsking(false)}>Keep it</button></div>
        </div>
      ) : null}
      {error ? <p role="alert" className="mt-3 text-bad-ink">{error}</p> : null}
    </div>
  );
}
