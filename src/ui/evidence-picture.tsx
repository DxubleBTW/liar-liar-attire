"use client";
/** One big picture with everything that can be laid over it or swapped in for comparison. */
import { useEffect, useRef, useState, ViewTransition, type CSSProperties } from "react";
import type { MarkState, Quad } from "@/core/domain";
import type { Focus } from "./focus";
import { useWipe } from "./wipe";

export interface View { id: string; label: string; src: string; alt: string; stamp: string }
/** `light` is the check or square that a row of evidence points at. */
export interface Region { quad: Quad; name: string; light: string }
export interface MarkSpot { quad: Quad; number: number; state: MarkState; light: string }

const points = (q: Quad): string => q.map((p) => `${p.x.toFixed(1)},${p.y.toFixed(1)}`).join(" ");
const boxOf = (f: Focus): string => [f.x, f.y, f.width, f.height].map((v) => v.toFixed(1)).join(" ");
const FIB: readonly MarkState[] = ["missing", "moved", "changed"];
const ZOOM_MS = 460;

export function EvidencePicture({ name, views, width, height, focus, regions, marks }: { name: string; views: readonly View[]; width: number; height: number; focus: Focus | null; regions: readonly Region[]; marks: readonly MarkSpot[] }) {
  const whole = { x: 0, y: 0, width, height };
  const start = focus ?? whole;
  const [wanted, setWanted] = useState(views[0]!.id);
  const [shown, setShown] = useState(views[0]!.id);
  const [marked, setMarked] = useState(true);
  const [close, setClose] = useState(focus !== null);
  const { change, squares } = useWipe();
  const svg = useRef<SVGSVGElement>(null);
  const zoom = useRef(0);
  useEffect(() => () => cancelAnimationFrame(zoom.current), []);

  const view = views.find((v) => v.id === shown) ?? views[0]!;
  const first = view.id === views[0]!.id;
  const unit = (focus && close ? focus : whole).width / 100;
  const overlay = marked && first;
  const show = (id: string): void => { if (id === wanted) return; setWanted(id); change(() => setShown(id)); };
  /** Moves the camera instead of cutting to the other size. */
  const turn = (): void => {
    if (!focus || !svg.current) return;
    const [from, to] = close ? [focus, whole] : [whole, focus];
    setClose(!close);
    cancelAnimationFrame(zoom.current);
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) { svg.current.setAttribute("viewBox", boxOf(to)); return; }
    const began = performance.now();
    const step = (now: number): void => {
      const p = Math.min(1, (now - began) / ZOOM_MS), k = 1 - (1 - p) ** 4;
      const mix = (key: keyof Focus): number => from[key] + (to[key] - from[key]) * k;
      svg.current?.setAttribute("viewBox", boxOf({ x: mix("x"), y: mix("y"), width: mix("width"), height: mix("height") }));
      if (p < 1) zoom.current = requestAnimationFrame(step);
    };
    zoom.current = requestAnimationFrame(step);
  };

  return (
    <figure>
      <ViewTransition name={name} share="morph" default="none">
        <div className="relative overflow-clip rounded-[20px] bg-solid" style={{ aspectRatio: start.width / start.height }}>
          <svg ref={svg} viewBox={boxOf(start)} role="img" aria-label={view.alt} className="proof absolute inset-0 size-full">
            <image href={view.src} width={width} height={height} preserveAspectRatio="xMidYMid meet" />
            {overlay ? marks.map((m, i) => {
              const fib = FIB.includes(m.state);
              const unsure = m.state === "hidden" || m.state === "unreadable";
              const [x, y] = [m.quad.reduce((s, p) => s + p.x, 0) / 4, m.quad.reduce((s, p) => s + p.y, 0) / 4];
              return (
                <g key={m.number} data-light={m.light} className="proof-mark" style={{ "--n": i } as CSSProperties}>
                  <polygon points={points(m.quad)} fill={fib ? "var(--bad)" : "none"} fillOpacity="0.22" stroke={fib ? "var(--bad)" : unsure ? "var(--night)" : "var(--good)"} strokeWidth={fib ? unit * 0.7 : unit * 0.4} strokeLinejoin="round" strokeDasharray={unsure || m.state === "missing" ? `${unit} ${unit * 0.6}` : undefined} />
                  {fib ? <Label x={x} y={y} text={String(m.number)} unit={unit} /> : null}
                </g>
              );
            }) : null}
            {overlay ? regions.map((r, i) => {
              const [x, y] = [r.quad.reduce((s, p) => s + p.x, 0) / 4, Math.min(...r.quad.map((p) => p.y))];
              // A check that points at many spots gets one flat patch. Lines around each spot would hide the picture.
              const patch = regions.filter((o) => o.name === r.name).length > 1;
              return (
                <g key={i} data-light={r.light} className="proof-mark" style={{ "--n": i } as CSSProperties}>
                  <polygon points={points(r.quad)} fill="var(--bad)" fillOpacity={patch ? 0.32 : 0.1} stroke={patch ? "none" : "var(--bad)"} strokeWidth={unit * 0.7} strokeLinejoin="round" />
                  {i === regions.findIndex((o) => o.name === r.name) ? <Label x={x} y={y - unit * 1.8} text={r.name} unit={unit} /> : null}
                </g>
              );
            }) : null}
          </svg>
          <span className="stamp absolute left-3 top-3">{view.stamp}</span>
          {squares}
        </div>
      </ViewTransition>
      <figcaption className="no-print mt-4 flex flex-wrap items-center gap-x-5 gap-y-2">
        <span className="flex flex-wrap gap-2" role="group" aria-label="Choose the picture">
          {views.map((v) => (
            <button key={v.id} type="button" className="pick" aria-pressed={v.id === wanted} onClick={() => show(v.id)}>{v.label}</button>
          ))}
        </span>
        {regions.length + marks.length > 0 ? (
          <label className="flex min-h-11 items-center gap-2.5"><input type="checkbox" className="check" checked={marked} disabled={!first} onChange={(e) => setMarked(e.target.checked)} />Mark what we found</label>
        ) : null}
        {focus ? <button type="button" className="min-h-11 font-semibold underline" onClick={turn}>{close ? "Whole picture" : "Closer"}</button> : null}
      </figcaption>
    </figure>
  );
}

function Label({ x, y, text, unit }: { x: number; y: number; text: string; unit: number }) {
  const w = (text.length * 1.42 + 2) * unit;
  return (
    <g>
      <rect x={x - w / 2} y={y - unit * 1.8} width={w} height={unit * 3.6} rx={unit * 0.8} fill="var(--night)" />
      <text x={x} y={y + unit * 0.9} textAnchor="middle" fontSize={unit * 2.5} fontWeight="700" fill="var(--ice)">{text}</text>
    </g>
  );
}
