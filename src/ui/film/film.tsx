"use client";
/** The first page: one dark room, 28 squares, and a new trick with every push of the wheel. The 3D part loads after the words. */
import Link from "next/link";
import { useCallback, useEffect, useRef, useState, type CSSProperties, type KeyboardEvent as Key } from "react";
import type { Chapter, ChapterId, Question, Tab } from "./chapters";
import { FlipTitle } from "./flip-title";
import { INKS, inkOf } from "./stage/forms";
import type { Stage, StageOptions } from "./stage/stage";
import { nextPlace, WheelSteps } from "./steps";
import { stillName, STILLS, TALL } from "./stills";

export interface FilmProps {
  chapters: readonly (Chapter & { id: ChapterId })[];
  verdicts: StageOptions["verdicts"];
  blind: StageOptions["blind"];
  shirt: string;
  garments: StageOptions["garments"];
}
/** How long each tab stays before the next one opens by itself, in ms. Once through, then it stops. */
const STAY: Partial<Record<ChapterId, readonly number[]>> = { repaint: [2300, 1500], clothes: [6200] };
const stayOf = (id: ChapterId, tab: number): number => STAY[id]?.[tab] ?? STAY[id]?.[0] ?? 4600;
const KEYS: Record<string, 1 | -1> = { ArrowDown: 1, PageDown: 1, " ": 1, ArrowUp: -1, PageUp: -1 };
const calmly = (): boolean => window.matchMedia("(prefers-reduced-motion: reduce)").matches;
/** False without WebGL, and where the browser would have to draw it on the processor. Not every browser owns up to that, so the name of the chip is read too. */
function quickEnough(): boolean {
  const gl = document.createElement("canvas").getContext("webgl2", { failIfMajorPerformanceCaveat: true });
  if (!gl) return false;
  const chip = String(gl.getParameter(gl.getExtension("WEBGL_debug_renderer_info")?.UNMASKED_RENDERER_WEBGL ?? gl.RENDERER));
  gl.getExtension("WEBGL_lose_context")?.loseContext();
  return !/swiftshader|llvmpipe|softpipe|software|basic render/i.test(chip);
}

export function Film({ chapters, verdicts, blind, shirt, garments }: FilmProps) {
  const film = useRef<HTMLDivElement>(null);
  const host = useRef<HTMLDivElement>(null);
  const canvas = useRef<HTMLCanvasElement>(null);
  const stamp = useRef<HTMLParagraphElement>(null);
  const labels = useRef<HTMLParagraphElement[]>([]);
  const stage = useRef<Stage | null>(null);
  /** The scene that is on. `at` follows it one render later. */
  const now = useRef(0);
  const [at, setAt] = useState(0);
  const [tabs, setTabs] = useState<Partial<Record<ChapterId, number>>>({});
  const [auto, setAuto] = useState(true);
  const [found, setFound] = useState<readonly number[]>([]);
  const [ai, setAi] = useState(false);
  const [state, setState] = useState<"waiting" | "running" | "flat">("waiting");
  const last = chapters.length - 1;
  const here = chapters[at]!;
  const tab = tabs[here.id] ?? 0;

  useEffect(() => {
    let gone = false;
    let made: Stage | null = null;
    const start = async (): Promise<void> => {
      if (!quickEnough()) throw new Error("This computer draws 3D without a graphics chip.");
      const { Stage: Make } = await import("./stage/stage");
      const font = getComputedStyle(host.current!).fontFamily;
      await document.fonts.load(`800 100px ${font}`, "0123456789!?");
      if (gone) return;
      made = new Make({
        canvas: canvas.current!, host: host.current!, font, calm: calmly(), shirt, garments, verdicts, blind, labels: labels.current, stamp: stamp.current!,
        onFound: (square) => setFound((was) => [...new Set([...was, square])]),
        onSide: setAi,
        onTrouble: () => fall(new Error("This computer is too slow for the 3D scenes.")),
        onPaint: (percent) => film.current?.querySelectorAll("[data-live]").forEach((el) => { el.textContent = `${percent}%`; }),
      });
      stage.current = made;
      setState("running");
      await made.load();
    };
    /** Without a graphics chip the scenes are pictures. */
    const fall = (why: unknown): void => { console.info(`The first page shows still pictures. ${String(why)}`); made?.dispose(); made = stage.current = null; if (!gone) setState("flat"); };
    start().catch(fall);
    return () => { gone = true; made?.dispose(); stage.current = null; };
  }, [shirt, garments, verdicts, blind]);

  /** Where the scenes are on the page, in px from its top. */
  const marks = useCallback(() => {
    const box = film.current!.getBoundingClientRect();
    const step = box.height / chapters.length;
    const top = window.scrollY + box.top;
    return { top, step, end: top + step * last + 1 };
  }, [chapters.length, last]);
  const show = useCallback((n: number) => {
    if (n === now.current) return;
    now.current = n;
    setAt(n);
    // A scene always starts from its beginning.
    setTabs({});
    setAuto(true);
    setFound([]);
    if (!stage.current) setAi(false);
  }, []);
  /** The scene changes at once. The page jumps along without anybody seeing it, because the stage stays in place. */
  const visit = useCallback((n: number) => {
    const { top, step, end } = marks();
    const back = window.scrollY > end + 2 && n === last;
    show(n);
    window.scrollTo({ top: top + step * n + 1, behavior: back && !calmly() ? "smooth" : "instant" });
  }, [marks, show, last]);
  const move = useCallback((way: 1 | -1) => {
    const { end } = marks();
    if (way > 0 && now.current === last) window.scrollTo({ top: end + window.innerHeight, behavior: calmly() ? "instant" : "smooth" });
    else if (way < 0 && window.scrollY > end + 2) visit(last);
    else if (now.current + way >= 0) visit(now.current + way);
  }, [marks, visit, last]);

  // One push of the wheel, one swipe or one key is one scene.
  useEffect(() => {
    const box = host.current!;
    const wheel = new WheelSteps();
    const stop = new AbortController();
    const { signal } = stop;
    /** Below the last scene the page scrolls as usual, except on the way back up. */
    const mine = (way: number): boolean => { const past = window.scrollY - marks().end; return past <= 2 || (way < 0 && past <= window.innerHeight); };
    window.addEventListener("wheel", (e) => {
      if (e.ctrlKey || e.defaultPrevented || Math.abs(e.deltaX) > Math.abs(e.deltaY) || !mine(e.deltaY) || scrolls(e.target, e.deltaY)) return;
      e.preventDefault();
      const way = wheel.push(e.deltaY * [1, 33, 400][e.deltaMode]!, e.timeStamp);
      if (way) move(way);
    }, { passive: false, signal });

    let key = -Infinity;
    window.addEventListener("keydown", (e) => {
      const to = e.target as Element;
      const way = KEYS[e.key];
      if (!way || e.defaultPrevented || e.ctrlKey || e.metaKey || e.altKey || to.closest("input, textarea, select, footer") || (e.key === " " && to.closest("a, button, summary"))) return;
      const turned = e.key === " " && e.shiftKey ? -1 : way;
      if (!mine(turned)) return;
      e.preventDefault();
      if (e.timeStamp - key < 380) return;
      key = e.timeStamp;
      move(turned);
    }, { signal });

    let finger: { x: number; y: number; way: "" | "side" | "up"; done: boolean } | null = null;
    let swiped = false;
    box.addEventListener("pointerdown", (e) => {
      swiped = false;
      finger = e.pointerType === "touch" && e.isPrimary && !scrolls(e.target, 0) ? { x: e.clientX, y: e.clientY, way: "", done: false } : null;
    }, { signal });
    box.addEventListener("pointermove", (e) => {
      if (!finger || !e.isPrimary) return;
      const [dx, dy] = [e.clientX - finger.x, e.clientY - finger.y];
      if (!finger.way && Math.hypot(dx, dy) > 9) {
        finger.way = Math.abs(dy) > Math.abs(dx) * 1.1 ? "up" : "side";
        if (finger.way === "up") stage.current?.letGo();
      }
      if (finger.way !== "up" || finger.done) return;
      if (Math.abs(dy) < 36) { stage.current?.scroll(-dy / 110); return; }
      finger.done = swiped = true;
      stage.current?.scroll(0);
      move(dy < 0 ? 1 : -1);
    }, { signal });
    const lift = (): void => { if (finger) stage.current?.scroll(0); finger = null; };
    box.addEventListener("pointerup", lift, { signal });
    box.addEventListener("pointercancel", lift, { signal });
    // A swipe that starts on a button is not a tap on it.
    box.addEventListener("click", (e) => { if (!swiped) return; swiped = false; e.preventDefault(); e.stopPropagation(); }, { capture: true, signal });
    return () => stop.abort();
  }, [marks, move]);

  // The scroll bar, find in page and a changed window size still work.
  useEffect(() => {
    let rest = 0;
    const settle = (): void => {
      const { top, step, end } = marks();
      const to = top + step * now.current + 1;
      if (window.scrollY <= end + 2 && Math.abs(window.scrollY - to) > 2) window.scrollTo({ top: to, behavior: "instant" });
    };
    const read = (): void => {
      const { top, step } = marks();
      show(nextPlace((window.scrollY - top) / step, now.current, last));
      clearTimeout(rest);
      rest = window.setTimeout(settle, 450);
    };
    const { top, step } = marks();
    show(Math.min(last, Math.max(0, Math.round((window.scrollY - top) / step))));
    window.addEventListener("scroll", read, { passive: true });
    window.addEventListener("resize", settle);
    return () => { clearTimeout(rest); window.removeEventListener("scroll", read); window.removeEventListener("resize", settle); };
  }, [marks, show, last]);

  useEffect(() => { if (state === "running") stage.current?.go(here.id, tab); }, [here.id, tab, state]);

  // On the first scene the room leans toward the next one now and then, until somebody moves on.
  useEffect(() => {
    if (at !== 0 || state !== "running" || calmly()) return;
    let back = 0;
    const nod = setInterval(() => { stage.current?.scroll(0.42); back = window.setTimeout(() => stage.current?.scroll(0), 380); }, 4400);
    return () => { clearInterval(nod); clearTimeout(back); };
  }, [at, state]);

  // Tabs open one after another until somebody takes over.
  const count = here.tabs?.length ?? 0;
  const running = auto && count > 0 && tab < count - 1 && state === "running";
  useEffect(() => {
    if (!running || calmly()) return;
    const timer = setTimeout(() => setTabs((was) => ({ ...was, [here.id]: tab + 1 })), stayOf(here.id, tab));
    return () => clearTimeout(timer);
  }, [running, here.id, tab]);

  const pick = (id: ChapterId, n: number): void => { setAuto(false); setTabs((was) => ({ ...was, [id]: n })); };
  // The shirt always paints itself to the end. The other scenes wait for a reader.
  const hold = (id: ChapterId): void => { if (id !== "repaint") setAuto(false); };

  return (
    <div ref={film} className="film" style={{ "--scenes": chapters.length } as CSSProperties} data-state={state}>
      <div ref={host} className="film-stage">
        <canvas ref={canvas} aria-hidden="true" className="film-canvas" />
        {state === "flat" && <Still name={stillName(here.id, here.tabs ? tab : 0, here.id === "clothes" ? ai : found.length > 0)} next={chapters[at + 1] && stillName(chapters[at + 1]!.id, 0, false)} />}
        {chapters.map((c, n) => (
          <article key={c.id} aria-labelledby={`${c.id}-title`} data-on={n === at} className={`scene scene-${c.id}`}>
            <FlipTitle as={n ? "h2" : "h1"} id={`${c.id}-title`} title={c.title} fib={c.fib} />
            <div className="scene-notes" onPointerEnter={() => hold(c.id)} onFocus={() => hold(c.id)}>
              <p className="scene-lead">{state === "flat" ? c.stillLead ?? c.lead : c.lead}</p>
              {c.tabs && <Tabs scene={c.id} tabs={c.tabs} open={tabs[c.id] ?? 0} live={c.id === "repaint" && state !== "flat"} timed={n === at && running} stay={stayOf(c.id, tabs[c.id] ?? 0)} onPick={(k) => pick(c.id, k)} />}
              {c.questions && <Questions questions={c.questions} on={n === at} onOpen={(k) => pick(c.id, k)} />}
              {c.id === "wrong" && <Finds found={n === at ? found : []} onShow={() => { if (stage.current) stage.current.reveal(); else setFound(SLOTS.map((s) => s.square)); }} />}
              {c.id === "clothes" && <button type="button" className="chip" onClick={() => { setAuto(false); if (stage.current) stage.current.turnTo(!ai); else setAi(!ai); }}>{ai ? "See the shop’s photo" : "See the AI try-on"}</button>}
              {n === 0 && <p className="scene-act"><Link href="/audits/new" className="btn">Check a product</Link><Link href="/audits/sample-update" className="btn btn-plain">See a finished check</Link></p>}
              {c.id === "yours" && <p className="scene-act"><Link href="/audits/new" className="btn">Check a product</Link><Link href="/shop" className="btn btn-plain">Walk through the shop</Link></p>}
            </div>
          </article>
        ))}
        {verdicts.map((n, pile) => <p key={pile} ref={(el) => { if (el) labels.current[pile] = el; }} aria-hidden="true" className="pile-label">{n}</p>)}
        <p ref={stamp} className="film-stamp">{here.id === "clothes" && !ai ? "Shop photo" : "Simulated try-on"}</p>
        <nav aria-label="Scenes" className="film-row" data-first={at === 0}>
          <ol>
            {chapters.map((c, n) => (
              <li key={c.id}>
                <a href={`#${c.id}`} aria-current={n === at ? "step" : undefined} style={{ "--ink": INKS[inkOf([0, 1, 2, 14, 3, 18, 19, 6, 17][n]!)] } as CSSProperties}
                  onClick={(e) => { e.preventDefault(); visit(n); }}><i>{c.name}</i><span aria-hidden="true">{n + 1}</span></a>
              </li>
            ))}
          </ol>
        </nav>
        <button type="button" className="cue" data-first={at === 0} data-gone={at === last} onClick={() => move(1)}>
          <span className="cue-says">{at === 0 ? <><span className="with-mouse">Scroll down</span><span className="with-finger">Swipe up</span></> : <>Next: {chapters[Math.min(last, at + 1)]!.name}</>}</span>
          <span className="cue-tile" aria-hidden="true">{DOWN}</span>
        </button>
      </div>
      {chapters.map((c, n) => <span key={c.id} id={c.id} className="film-mark" style={{ "--n": n } as CSSProperties} />)}
    </div>
  );
}

const DOWN = <svg viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="2.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="m5 7.5 5 5 5-5" /></svg>;

/** One scene as a picture. The one before stays under it until it has loaded. */
function Still({ name, next }: { name: string; next: string | undefined }) {
  const [names, setNames] = useState<readonly string[]>([name]);
  if (names.at(-1) !== name) setNames([names.at(-1)!, name]);
  useEffect(() => { if (next) new Image().src = `${STILLS}/${window.matchMedia(TALL).matches ? "tall" : "wide"}/${next}.webp`; }, [next]);
  return names.map((n) => (
    <picture key={n} className="film-still">
      <source media={TALL} srcSet={`${STILLS}/tall/${n}.webp`} />
      <img src={`${STILLS}/wide/${n}.webp`} alt="" draggable={false} onLoad={(e) => { e.currentTarget.dataset.on = "true"; }} />
    </picture>
  ));
}

/** Is this inside notes that can scroll by themselves? 0 asks for either way. */
function scrolls(target: EventTarget | null, way: number): boolean {
  const box = (target as Element | null)?.closest(".scene-notes");
  if (!box || box.scrollHeight <= box.clientHeight + 2) return false;
  return way === 0 || (way > 0 ? box.scrollTop + box.clientHeight < box.scrollHeight - 2 : box.scrollTop > 2);
}

function Tabs({ scene, tabs, open, live, timed, stay, onPick }: { scene: string; tabs: readonly Tab[]; open: number; live: boolean; timed: boolean; stay: number; onPick(n: number): void }) {
  const list = useRef<HTMLDivElement>(null);
  const keys = (e: Key): void => {
    const to = { ArrowRight: open + 1, ArrowLeft: open - 1, Home: 0, End: tabs.length - 1 }[e.key];
    if (to === undefined) return;
    e.preventDefault();
    const n = (to + tabs.length) % tabs.length;
    onPick(n);
    list.current!.querySelectorAll("button")[n]!.focus();
  };
  return (
    <>
      <div ref={list} role="tablist" aria-label="More about this" className="chips" onKeyDown={keys}>
        {tabs.map((t, n) => (
          <button key={t.id} type="button" role="tab" id={`${scene}-${t.id}`} aria-selected={n === open} aria-controls={`${scene}-says`} tabIndex={n === open ? 0 : -1} className="chip"
            data-timed={timed && n === open} style={{ "--stay": `${stay}ms` } as CSSProperties} onClick={() => onPick(n)}>{t.name}</button>
        ))}
      </div>
      {/* All answers share one place, so nothing below them moves. */}
      <div role="tabpanel" id={`${scene}-says`} aria-labelledby={`${scene}-${tabs[open]!.id}`} className="scene-says">
        {tabs.map((t, n) => (
          <div key={t.id} data-on={n === open} inert={n !== open}>
            <Figure big={t.big} unit={t.unit} live={live} />
            <p>{t.says}{t.link && <> <Link href={t.link.href}>{t.link.name}</Link></>}</p>
          </div>
        ))}
      </div>
    </>
  );
}

/** One number or word, set large. Its letters turn over one by one when it comes up. A live one counts along with the stage. */
const Figure = ({ big, unit, live = false }: { big: string; unit: string; live?: boolean }) => (
  <p className="figure"><span className="sr-only">{big}</span><span aria-hidden="true">{live ? <span className="roll" data-live>0%</span> : [...big].map((c, n) => <span key={n} className="roll" style={{ "--n": n } as CSSProperties}>{c}</span>)}</span> <span>{unit}</span></p>
);

/** Click a question and its answer drops down. One is open at a time. The squares show "?" until then. */
function Questions({ questions, on, onOpen }: { questions: readonly Question[]; on: boolean; onOpen(n: number): void }) {
  const list = useRef<HTMLDivElement>(null);
  const all = (): HTMLDetailsElement[] => [...list.current!.querySelectorAll("details")];
  // Everything is closed again when the scene has gone.
  useEffect(() => { if (!on) all().forEach((d) => { d.open = false; }); }, [on]);
  return (
    <div ref={list} className="faq">
      {questions.map((q) => (
        <details key={q.id} name="faq" onToggle={() => { if (on) onOpen(all().findIndex((d) => d.open) + 1); }}>
          <summary>{q.ask}{DOWN}</summary>
          <p>{q.says}{q.link && <> <Link href={q.link.href}>{q.link.name}</Link></>}</p>
        </details>
      ))}
    </div>
  );
}

const FINDS = [{ squares: [5, 10], says: "6 and 11 traded places." }, { squares: [13], says: "14 came back as 41. We never printed a 41." }] as const;
/** What the visitor finds, in the order of the shirt. */
const SLOTS = [{ find: 0, square: 5, shows: "6" }, { find: 0, square: 10, shows: "11" }, { find: 1, square: 13, shows: "41" }] as const;
function Finds({ found, onShow }: { found: readonly number[]; onShow(): void }) {
  const got = FINDS.filter((f) => f.squares.some((s) => found.includes(s)));
  const n = got.reduce((sum, f) => sum + f.squares.length, 0);
  return (
    <>
      <div className="scene-says" data-on="true"><div key={n} data-on="true" className="finds"><Figure big={`${n}`} unit="of 3 found" /></div></div>
      <div className="finds-row">
        {SLOTS.map((s) => (
          <span key={s.square} aria-hidden="true" className="slot" data-on={got.includes(FINDS[s.find])} style={{ "--ink": INKS[inkOf(s.square)], "--says": s.square === 10 ? "var(--night)" : "white" } as CSSProperties}><i>?</i><b>{s.shows}</b></span>
        ))}
        <button type="button" className="chip" disabled={n === 3} onClick={onShow}>Show me</button>
      </div>
      <p className="finds-list" aria-live="polite">{got.length ? got.map((f) => <span key={f.says}>{f.says}</span>) : <span>Hint: count from 1 to 28.</span>}</p>
    </>
  );
}
