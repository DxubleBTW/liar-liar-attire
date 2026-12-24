"use client";
import Link from "next/link";
import { useEffect, useRef, useState, type FormEvent, type ReactNode } from "react";
import { ApiErrorSchema, LiveStatusSchema, LiveTrySchema, type LiveStatus, type LiveTry } from "@/shared/api";
import { EvidenceRow, when } from "./bits";

export interface TryChoice { id: string; name: string; drawing: ReactNode }
const LOST = "We could not reach the server. Look at your connection and try again.";
const problemOf = (body: unknown): string => {
  const parsed = ApiErrorSchema.safeParse(body);
  return parsed.success ? parsed.data.error.message : LOST;
};

export function TryLive({ products }: { products: readonly TryChoice[] }) {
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

  if (status === null) return <p className="mt-10" role="status">Checking whether live try-ons are on.</p>;
  if (!status.available) {
    return (
      <div className="mt-10 max-w-2xl border-l-4 border-ink pl-6">
        <h2 className="text-2xl">Live try-ons are off right now</h2>
        <p className="mt-2">{status.reason}</p>
        <p className="mt-2 text-soft">The sample check shows the same steps from start to finish, with simulated pictures.</p>
        <Link href="/audits/sample-update" className="btn mt-5">Open the sample check</Link>
      </div>
    );
  }

  const done = tried?.state.status === "done" ? tried.state : null;
  return (
    <div className="mt-10 grid gap-14 lg:grid-cols-2">
      <form onSubmit={(e) => void send(e)} className="grid content-start gap-8">
        <fieldset>
          <legend className="font-semibold">1. Pick a product</legend>
          <div className="mt-3 grid grid-cols-3 gap-2">
            {products.map((p) => (
              <label key={p.id} className={`block border-[3px] bg-sheet p-2 text-center has-focus-visible:outline-3 has-focus-visible:outline-violet ${product === p.id ? "border-ink" : "border-transparent hover:border-line"}`}>
                <input type="radio" name="product" className="sr-only" checked={product === p.id} onChange={() => setProduct(p.id)} />
                <span className="block aspect-square">{p.drawing}</span><span className="text-sm font-medium leading-tight">{p.name}</span>
              </label>
            ))}
          </div>
        </fieldset>
        <div>
          <label className="font-semibold" htmlFor="photo">2. Choose a photo of yourself</label>
          <p className="text-[0.95rem] text-soft">Standing, facing the camera, arms a little away from your sides, hem in view. JPEG, PNG or WebP, up to 12 MB.</p>
          <input id="photo" type="file" accept="image/jpeg,image/png,image/webp" className="field mt-2 cursor-pointer file:mr-4 file:cursor-pointer file:border-0 file:bg-ink file:px-3 file:py-1 file:font-semibold file:text-sheet"
            onChange={(e) => { const file = e.target.files?.[0]; setPhoto(file ? { file, url: URL.createObjectURL(file) } : null); setError(null); }} />
          {/* A plain img: this preview never leaves the browser. */}
          {/* eslint-disable-next-line @next/next/no-img-element */}
          {photo ? <img src={photo.url} alt="The photo you chose" className="mt-3 max-h-72" /> : null}
        </div>
        <fieldset>
          <legend className="font-semibold">3. Say yes to both</legend>
          <label className="mt-2 flex gap-3 py-2"><input type="checkbox" className="mt-1 size-5 shrink-0 accent-ink" checked={adult} onChange={(e) => setAdult(e.target.checked)} />I am 18 or older, and this is a photo of me.</label>
          <label className="flex gap-3 py-2"><input type="checkbox" className="mt-1 size-5 shrink-0 accent-ink" checked={consent} onChange={(e) => setConsent(e.target.checked)} />You may send my photo to Clothsy to make this one try-on.</label>
          <p className="mt-2 text-[0.95rem] text-soft">We remove the location and other hidden data first. We keep your photo and the result for 24 hours at most, and you can delete our copies at any time. We do not recognize faces or measure bodies. Clothsy has its own rules for its copy.</p>
        </fieldset>
        {error ? <p role="alert" className="font-semibold text-scorch-ink">{error}</p> : null}
        <div>
          <button className="btn" disabled={busy || running !== null}>{busy ? "Sending" : running ? "Making your try-on" : "Make one try-on"}</button>
          <p className="mt-2 text-[0.95rem] text-soft">{status.leftToday} left today for everyone who visits.</p>
        </div>
      </form>

      <section aria-live="polite" aria-label="Your result">
        {deleted ? <p className="border-l-4 border-calm pl-5 font-semibold">Deleted. We no longer have your photo or the result.</p> : null}
        {running ? <p className="border-l-4 border-ink pl-5">Clothsy is making the picture. You can stay on this page. We look every few seconds.</p> : null}
        {tried?.state.status === "failed" ? <><h2 ref={result} tabIndex={-1} className="text-2xl">That did not work</h2><p className="mt-2">{tried.state.failure.message}</p></> : null}
        {done && tried ? (
          <>
            <h2 ref={result} tabIndex={-1} className="text-2xl">Your try-on</h2>
            <div className="relative mt-4">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src={done.image} alt={`AI-generated try-on of the ${products.find((p) => p.id === tried.productId)?.name ?? "product"} on your photo`} className="w-full" />
              <span className="stamp absolute left-3 top-3">AI-generated try-on</span>
            </div>
            <p className="mt-3 text-[0.95rem] text-soft">{done.source.mode === "simulated" ? "Simulated." : `Live Clothsy result from ${when(done.source.capturedAt)}, in ${(done.latencyMs / 1000).toFixed(1)} seconds.`} Fit, color and drape may differ from the real garment. Without a test shirt on your own photo we can check less than in a full check.</p>
            <ul className="mt-4">{done.reading.findings.map((f) => <EvidenceRow key={f.check} finding={f} />)}</ul>
          </>
        ) : null}
        {tried && !running ? <button type="button" className="btn btn-plain mt-6" onClick={() => void remove()}>Delete my photo and the result</button> : null}
      </section>
    </div>
  );
}
