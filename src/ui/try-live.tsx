"use client";
import Image from "next/image";
import Link from "next/link";
import { useEffect, useRef, useState, type FormEvent } from "react";
import { VERDICT_LABEL, type Verdict } from "@/core/domain";
import { ApiErrorSchema, LiveStatusSchema, LiveTrySchema, type LiveStatus, type LiveTry } from "@/shared/api";
import { EvidenceRow, when } from "./bits";
import { Hanging } from "./garment";
import { VerdictIcon } from "./icons";
import { NECK_DOWN } from "./pictures";
import { Tile } from "./tile";

export interface TryChoice { id: string; name: string }
export interface SavedTry { href: string; image: string; name: string; verdict: Verdict }
const LOST = "We could not reach the server. Look at your connection and try again.";
const problemOf = (body: unknown): string => {
  const parsed = ApiErrorSchema.safeParse(body);
  return parsed.success ? parsed.data.error.message : LOST;
};

export function TryLive({ products, saved }: { products: readonly TryChoice[]; saved: readonly SavedTry[] }) {
  const [status, setStatus] = useState<LiveStatus | null>(null);
  const [product, setProduct] = useState(products[0]!.id);
  const [photo, setPhoto] = useState<{ file: File; url: string } | null>(null);
  const [adult, setAdult] = useState(false);
  const [consent, setConsent] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [tried, setTried] = useState<LiveTry | null>(null);
  const [deleted, setDeleted] = useState(false);
  const result = useRef<HTMLHeadingElement>(null);

  useEffect(() => {
    const stop = new AbortController();
    fetch("/api/live", { signal: stop.signal })
      .then(async (r) => setStatus(LiveStatusSchema.parse(await r.json())))
      .catch(() => { if (!stop.signal.aborted) setStatus({ available: false, reason: LOST, leftToday: 0 }); });
    return () => stop.abort();
  }, []);
  useEffect(() => () => { if (photo) URL.revokeObjectURL(photo.url); }, [photo]);

  const running = tried?.state.status === "running" ? tried.id : null;
  useEffect(() => {
    if (!running) return;
    let timer: ReturnType<typeof setTimeout>;
    let stopped = false;
    const ask = async (): Promise<void> => {
      const response = await fetch(`/api/live/${running}`).catch(() => null);
      const body: unknown = await response?.json().catch(() => null);
      if (stopped) return;
      const next = LiveTrySchema.safeParse(body);
      if (next.success) setTried(next.data);
      else if (response && response.status === 404) { setTried(null); return setError(problemOf(body)); }
      if (!next.success || next.data.state.status === "running") timer = setTimeout(() => void ask(), 2500);
    };
    timer = setTimeout(() => void ask(), 1500);
    return () => { stopped = true; clearTimeout(timer); };
  }, [running]);
  const settled = tried && tried.state.status !== "running" ? tried.id : null;
  useEffect(() => { if (settled) result.current?.focus(); }, [settled]);

  const send = async (event: FormEvent): Promise<void> => {
    event.preventDefault();
    if (!photo) return setError("Choose a photo first.");
    if (!adult || !consent) return setError("Please tick both boxes first.");
    setBusy(true); setError(null); setDeleted(false);
    const form = new FormData();
    form.set("photo", photo.file); form.set("productId", product); form.set("adult", "yes"); form.set("consent", "yes");
    const response = await fetch("/api/live", { method: "POST", body: form }).catch(() => null);
    const body: unknown = await response?.json().catch(() => null);
    setBusy(false);
    const next = LiveTrySchema.safeParse(body);
    if (response?.ok && next.success) setTried(next.data);
    else setError(problemOf(body));
  };
  const remove = async (): Promise<void> => {
    if (!tried) return;
    const response = await fetch(`/api/live/${tried.id}`, { method: "DELETE" }).catch(() => null);
    if (!response?.ok) return setError("We could not delete it just now. Try again. It is deleted by itself after 24 hours.");
    setTried(null); setPhoto(null); setAdult(false); setConsent(false); setDeleted(true);
  };

  // Both of these fill the screen, so the page below does not jump when the answer arrives.
  if (status === null) return <p className="mt-10 min-h-svh" role="status">Checking whether live try-ons are on…</p>;
  if (!status.available) {
    return (
      <div className="mt-10 min-h-svh">
        <p className="box max-w-[62ch]">{status.reason} {saved.length > 0 ? "Here are real ones we bought earlier. Open one to see what we found." : "The sample check shows the same steps with simulated pictures."}</p>
        {saved.length > 0 ? (
          <ul className="mt-8 grid grid-cols-2 gap-x-3 gap-y-8 sm:grid-cols-3 sm:gap-x-6">
            {saved.map((s, i) => (
              <li key={s.href}>
                <Link href={s.href} className="group block no-underline">
                  <span className="hang-in relative block aspect-square overflow-clip rounded-[18px] bg-solid" style={{ animationDelay: `${i * 70}ms` }}>
                    <span className="thumb absolute inset-0"><Image src={s.image} alt="" fill sizes="(min-width: 64rem) 640px, 72vw" className={NECK_DOWN} /></span>
                    <span className="stamp absolute left-2.5 bottom-2.5">AI-generated try-on</span>
                  </span>
                  <span className="mt-3 block font-semibold underline-offset-4 group-hover:underline">{s.name}</span>
                  <span className="tag mt-1 text-base"><VerdictIcon verdict={s.verdict} className="text-lg" />{VERDICT_LABEL[s.verdict]}</span>
                </Link>
              </li>
            ))}
          </ul>
        ) : null}
        <Link href={saved.length > 0 ? "/audits/clothsy-real" : "/audits/sample-update"} className="btn mt-9">{saved.length > 0 ? "Open the real check" : "Open the sample check"}</Link>
      </div>
    );
  }

  const done = tried?.state.status === "done" ? tried.state : null;
  return (
    <div className="mt-10 grid gap-x-14 gap-y-12 grid-cols-1 lg:grid-cols-[minmax(0,1.1fr)_minmax(0,1fr)]">
      <form onSubmit={(e) => void send(e)} className="grid content-start gap-8">
        <fieldset>
          <legend className="small-heading">1. Pick a product</legend>
          <div className="mt-3 grid grid-cols-3 gap-2">
            {products.map((p) => (
              <label key={p.id} className="choice p-2 text-center">
                <input type="radio" name="product" className="sr-only" checked={product === p.id} onChange={() => setProduct(p.id)} />
                <span className="mx-auto block aspect-[3/4] w-[90%]"><Hanging product={p.id} sizes="180px" /></span><span className="mt-1 block text-base font-medium leading-tight">{p.name}</span>
              </label>
            ))}
          </div>
        </fieldset>
        <div>
          <label className="small-heading block" htmlFor="photo">2. Choose a photo of yourself</label>
          <p className="text-base text-soft">Standing, facing the camera, arms a little away from your sides, hem in view. JPEG, PNG or WebP, up to 12 MB.</p>
          <input id="photo" type="file" accept="image/jpeg,image/png,image/webp" className="field mt-2 cursor-pointer file:mr-4 file:cursor-pointer file:rounded-[7px] file:border-0 file:bg-ice file:px-3 file:py-1 file:font-semibold file:text-night"
            onChange={(e) => { const file = e.target.files?.[0]; setPhoto(file ? { file, url: URL.createObjectURL(file) } : null); setError(null); }} />
        </div>
        <fieldset>
          <legend className="small-heading">3. Say yes to both</legend>
          <label className="mt-2 flex gap-3 py-2"><input type="checkbox" className="check" checked={adult} onChange={(e) => setAdult(e.target.checked)} />I am 18 or older, and this is a photo of me.</label>
          <label className="flex gap-3 py-2"><input type="checkbox" className="check" checked={consent} onChange={(e) => setConsent(e.target.checked)} />You may send my photo to Clothsy to make this one try-on.</label>
          <p className="mt-2 text-base text-soft">We remove the location and other hidden data first. We keep your photo and the result for 24 hours at most, and you can delete our copies at any time. We do not recognize faces or measure bodies. Clothsy has its own rules for its copy.</p>
        </fieldset>
        {error ? <p role="alert" className="font-semibold text-bad-ink">{error}</p> : null}
        <div>
          <button className="btn" disabled={busy || running !== null}>{busy ? "Sending" : running ? "Making your try-on" : "Make one try-on"}</button>
          <p className="mt-2 text-base text-soft">{status.leftToday} left today for everyone who visits.</p>
        </div>
      </form>

      <section aria-live="polite" aria-label="Your result" className="lg:sticky lg:top-6 lg:self-start">
        {tried ? null : (
          <div className="relative aspect-[4/5] max-h-[78svh] w-full overflow-clip rounded-[20px] bg-[radial-gradient(58%_50%_at_50%_46%,var(--lamp),var(--night-dim))]">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            {photo ? <img src={photo.url} alt="The photo you chose" className="absolute inset-0 size-full object-cover object-top" /> : null}
            <span key={product} className={`hang-in absolute ${photo ? "bottom-4 right-4 h-[42%] w-[34%] rounded-[14px] bg-night/80 p-3" : "inset-x-[8%] inset-y-[4%]"}`}><Hanging product={product} alt={products.find((p) => p.id === product)?.name ?? ""} sizes="(min-width: 64rem) 480px, 80vw" /></span>
          </div>
        )}
        {deleted ? <p className="box box-good font-semibold">Deleted. We no longer have your photo or the result.</p> : null}
        {running ? (
          <div className="box">
            <p>Clothsy is making the picture. You can stay on this page. We look every few seconds.</p>
            <p aria-hidden="true" className="mt-4 grid w-fit grid-cols-4 gap-2 text-2xl">{Array.from({ length: 28 }, (_, i) => <span key={i} className="tile-wait" style={{ animationDelay: `${-(((i % 4) + Math.floor(i / 4)) * 130)}ms` }}><Tile tone={i % 3 ? "blank" : "violet"}>{i + 1}</Tile></span>)}</p>
          </div>
        ) : null}
        {tried?.state.status === "failed" ? <><h2 ref={result} tabIndex={-1} className="small-heading">That did not work</h2><p className="mt-2">{tried.state.failure.message}</p></> : null}
        {done && tried ? (
          <>
            <h2 ref={result} tabIndex={-1} className="small-heading">Your try-on</h2>
            <div className="relative mt-4">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src={done.image} alt={`AI-generated try-on of the ${products.find((p) => p.id === tried.productId)?.name ?? "product"} on your photo`} className="w-full rounded-[20px]" />
              <span className="stamp absolute left-3 top-3">AI-generated try-on</span>
            </div>
            <p className="mt-3 text-base text-soft">{done.source.mode === "simulated" ? "Simulated." : `Live Clothsy result from ${when(done.source.capturedAt)}, in ${(done.latencyMs / 1000).toFixed(1)} seconds.`} Fit, color and drape may differ from the real garment. Without a test shirt on your own photo we can check less than in a full check.</p>
            <ul className="mt-4">{done.reading.findings.map((f) => <EvidenceRow key={f.check} finding={f} />)}</ul>
          </>
        ) : null}
        {tried && !running ? <button type="button" className="btn btn-plain mt-6" onClick={() => void remove()}>Delete my photo and the result</button> : null}
      </section>
    </div>
  );
}
