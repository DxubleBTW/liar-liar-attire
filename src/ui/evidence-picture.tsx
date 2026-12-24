"use client";
/** One big picture with everything that can be laid over it or swapped in for comparison. */
import { useState } from "react";
import type { MarkState, Quad } from "@/core/domain";
import type { Focus } from "./focus";

export interface View { id: string; label: string; src: string; alt: string; stamp: string }
export interface Region { quad: Quad; name: string }
export interface MarkSpot { quad: Quad; number: number; state: MarkState }

const points = (q: Quad): string => q.map((p) => `${p.x.toFixed(1)},${p.y.toFixed(1)}`).join(" ");
const FIB: readonly MarkState[] = ["missing", "moved", "changed"];

export function EvidencePicture({ views, width, height, focus, regions, marks }: { views: readonly View[]; width: number; height: number; focus: Focus | null; regions: readonly Region[]; marks: readonly MarkSpot[] }) {
  const [shown, setShown] = useState(views[0]!.id);
  const [marked, setMarked] = useState(true);
  const view = views.find((v) => v.id === shown) ?? views[0]!;
  const first = view.id === views[0]!.id;
  const [close, setClose] = useState(focus !== null);
  const box = close && focus ? focus : { x: 0, y: 0, width, height };
  const unit = box.width / 100;
  const overlay = marked && first;
  return (
    <figure>
      <div className="relative bg-sheet">
        <svg viewBox={`${box.x} ${box.y} ${box.width} ${box.height}`} role="img" aria-label={view.alt} className="block h-auto w-full">
          <image href={view.src} width={width} height={height} preserveAspectRatio="xMidYMid meet" />
          {overlay ? marks.map((m) => {
            const fib = FIB.includes(m.state);
            const unsure = m.state === "hidden" || m.state === "unreadable";
            const [x, y] = [m.quad.reduce((s, p) => s + p.x, 0) / 4, m.quad.reduce((s, p) => s + p.y, 0) / 4];
            return (
              <g key={m.number}>
                <polygon points={points(m.quad)} fill={fib ? "#f4430e" : "none"} fillOpacity="0.22" stroke={fib ? "#f4430e" : unsure ? "#16131c" : "#0c6350"} strokeWidth={fib ? unit * 0.6 : unit * 0.35} strokeDasharray={unsure || m.state === "missing" ? `${unit} ${unit * 0.6}` : undefined} />
                {fib ? <Label x={x} y={y} text={String(m.number)} unit={unit} /> : null}
              </g>
            );
          }) : null}
          {overlay ? regions.map((r, i) => {
            const [x, y] = [r.quad.reduce((s, p) => s + p.x, 0) / 4, Math.min(...r.quad.map((p) => p.y))];
            return (
              <g key={i}>
                <polygon points={points(r.quad)} fill="#f4430e" fillOpacity="0.14" stroke="#f4430e" strokeWidth={unit * 0.6} strokeLinejoin="round" />
                {i === regions.findIndex((o) => o.name === r.name) ? <Label x={x} y={y - unit * 1.8} text={r.name} unit={unit} /> : null}
              </g>
            );
          }) : null}
        </svg>
        <span className="stamp absolute left-3 top-3">{view.stamp}</span>
      </div>
      <figcaption className="no-print mt-3 flex flex-wrap items-center gap-x-5 gap-y-2">
        <span className="flex flex-wrap gap-1" role="group" aria-label="Choose the picture">
          {views.map((v) => (
            <button key={v.id} type="button" aria-pressed={v.id === view.id} onClick={() => setShown(v.id)} className={`min-h-11 border-2 px-3 font-semibold ${v.id === view.id ? "border-ink bg-ink text-sheet" : "border-line bg-sheet hover:border-ink"}`}>{v.label}</button>
          ))}
        </span>
        {regions.length + marks.length > 0 ? (
          <label className="flex min-h-11 items-center gap-2"><input type="checkbox" className="size-5 accent-ink" checked={marked} disabled={!first} onChange={(e) => setMarked(e.target.checked)} />Mark what we found</label>
        ) : null}
        {focus ? <button type="button" className="min-h-11 font-semibold underline" onClick={() => setClose(!close)}>{close ? "Whole picture" : "Closer"}</button> : null}
      </figcaption>
    </figure>
  );
}

function Label({ x, y, text, unit }: { x: number; y: number; text: string; unit: number }) {
  const w = (text.length * 1.32 + 2) * unit;
  return (
    <g>
      <rect x={x - w / 2} y={y - unit * 1.7} width={w} height={unit * 3.4} fill="#16131c" />
      <text x={x} y={y + unit * 0.85} textAnchor="middle" fontSize={unit * 2.4} fontWeight="700" fill="#fffdf8">{text}</text>
    </g>
  );
}
