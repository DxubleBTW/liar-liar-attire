"use client";
/**
 * The first thing a visitor meets: the numbered test shirt on a drawn person, and a tape measure to drag across it.
 * Squares the tape has passed show what the checker found. Every mark here is a real reading of this picture.
 */
import Link from "next/link";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { MarkReading, Quad } from "@/core/domain";

export interface ScanMark extends Pick<MarkReading, "id" | "number" | "state"> { quad: Quad | null; note: string }

const SIZE = { width: 768, height: 1152 };
const VIEW = { x: 128, y: 205, width: 512, height: 575 };
const START = 268;
const END = 508;

const middle = (q: Quad): { x: number; y: number } => ({ x: q.reduce((s, p) => s + p.x, 0) / 4, y: q.reduce((s, p) => s + p.y, 0) / 4 });
const path = (q: Quad, grow = 0): string => {
  const c = middle(q);
  return `M${q.map((p) => `${(p.x + Math.sign(p.x - c.x) * grow).toFixed(1)} ${(p.y + Math.sign(p.y - c.y) * grow).toFixed(1)}`).join("L")}Z`;
};
const isFib = (m: ScanMark): boolean => m.state === "missing" || m.state === "moved" || m.state === "changed";
const WORD: Partial<Record<ScanMark["state"], string>> = { missing: "gone", moved: "moved", changed: "repainted" };

const list = (n: readonly number[]): string => (n.length > 1 ? `${n.slice(0, -1).join(", ")} and ${n.at(-1)}` : `${n[0]}`);

export function ScanStage({ image, marks, more }: { image: string; marks: readonly ScanMark[]; more: string }) {
  const [x, setX] = useState(START);
  const [touched, setTouched] = useState(false);
  const svg = useRef<SVGSVGElement>(null);
  const dragging = useRef(false);
  const placed = useMemo(() => marks.filter((m): m is ScanMark & { quad: Quad } => m.quad !== null), [marks]);

  // One sweep on arrival shows what the tape does. It stops for good as soon as the visitor takes over.
  useEffect(() => {
    if (touched) return;
    const still = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    let frame = 0;
    const began = performance.now() + 700;
    const step = (now: number): void => {
      const t = still ? 1 : Math.min(1, Math.max(0, (now - began) / 2600));
      setX(START + (400 - START) * (1 - (1 - t) ** 2.2));
      if (t < 1) frame = requestAnimationFrame(step);
    };
    frame = requestAnimationFrame(step);
    return () => cancelAnimationFrame(frame);
  }, [touched]);

  const follow = useCallback((e: React.PointerEvent) => {
    const matrix = svg.current?.getScreenCTM();
    if (!matrix) return;
    const at = new DOMPoint(e.clientX, e.clientY).matrixTransform(matrix.inverse());
    setTouched(true);
    setX(Math.max(START, Math.min(END, at.x)));
  }, []);

  const seen = placed.filter((m) => middle(m.quad).x < x);
  const fibs = seen.filter(isFib);
  const gone = fibs.filter((m) => m.state === "missing").map((m) => m.number);
  const moved = fibs.filter((m) => m.state === "moved").map((m) => m.number);
  const finished = seen.length === placed.length;
  const result = fibs.length === 0 ? "No fibs so far." : [gone.length ? `${list(gone)} ${gone.length > 1 ? "are" : "is"} gone.` : "", moved.length ? `${list(moved)} moved.` : ""].filter(Boolean).join(" ");

  return (
    <div className="relative flex h-full flex-col bg-studio">
      <div className="relative min-h-0 flex-1">
        <svg
          ref={svg} viewBox={`${VIEW.x} ${VIEW.y} ${VIEW.width} ${VIEW.height}`} preserveAspectRatio="xMidYMid slice"
          role="img" aria-label="Simulated try-on of the numbered test shirt on a drawn mannequin. Three squares are missing and two traded places."
          className="absolute inset-0 size-full cursor-ew-resize touch-pan-y select-none"
          onPointerDown={(e) => { dragging.current = true; e.currentTarget.setPointerCapture(e.pointerId); follow(e); }}
          onPointerMove={(e) => { if (dragging.current || e.pointerType === "mouse") follow(e); }}
          onPointerUp={() => { dragging.current = false; }} onPointerCancel={() => { dragging.current = false; }}
        >
          <image href={image} width={SIZE.width} height={SIZE.height} />
          {seen.filter((m) => m.state === "present").map((m) => (
            <path key={m.id} d={path(m.quad, 2.5)} fill="none" stroke="#fffdf8" strokeWidth="2.2" className="ember" />
          ))}
          {fibs.map((m) => <Fib key={m.id} mark={m} />)}
          <Tape x={x} />
        </svg>
        <p className="stamp absolute left-4 top-4">Simulated try-on</p>
      </div>

      <div className="border-t-2 border-ink bg-sheet px-5 py-4 md:px-7">
        <label className="block">
          <span className="font-semibold">Drag the tape across the shirt</span>
          <input
            type="range" min={0} max={100} value={Math.round(((x - START) / (END - START)) * 100)}
            onChange={(e) => { setTouched(true); setX(START + (Number(e.target.value) / 100) * (END - START)); }}
            aria-valuetext={`${seen.length} of ${placed.length} squares checked, ${fibs.length} changed`}
            className="mt-1 block h-8 w-full accent-ink"
          />
        </label>
        <div className="flex min-h-[4.5rem] flex-wrap items-center justify-between gap-x-6 gap-y-2">
          <p aria-live="polite" className="tabular-nums">
            <span className="font-semibold">{seen.length} of {placed.length} squares checked.</span>{" "}
            <span className={fibs.length ? "font-semibold text-scorch-ink" : "text-calm"}>{result}</span>
          </p>
          {finished ? <Link href={more} className="btn btn-small">See the whole check</Link> : null}
        </div>
      </div>
    </div>
  );
}

function Fib({ mark }: { mark: ScanMark & { quad: Quad } }) {
  const c = middle(mark.quad);
  const wide = Math.abs(mark.quad[1].x - mark.quad[0].x);
  return (
    <g>
      <path d={path(mark.quad, 3)} fill="#f4430e" fillOpacity={mark.state === "missing" ? 0.16 : 0.08} stroke="#f4430e" strokeWidth="3.4" strokeDasharray={mark.state === "missing" ? "6 4" : undefined} className="ember" />
      <g aria-hidden="true">
        {[-0.3, 0.02, 0.32].map((dx, i) => {
          const [fx, fy, s] = [c.x + dx * wide, mark.quad[2].y + 2, (i === 1 ? 1.25 : 0.95) * (wide / 34)];
          return (
            <g key={dx} transform={`translate(${fx.toFixed(1)} ${fy.toFixed(1)}) scale(${s.toFixed(2)})`}>
              <path className="flame" d="M0 -34C3 -24 11 -19 11 -9A11 10 0 0 1 -11 -9C-11 -15 -7 -17 -5 -22 -2 -20 -1 -18 0 -15 2 -20 2 -27 0 -34Z" fill={i === 1 ? "#f7a600" : "#f4430e"} />
            </g>
          );
        })}
      </g>
      <g className="ember">
        <rect x={c.x - 24} y={c.y - 9} width="48" height="18" fill="#16131c" />
        <text x={c.x} y={c.y + 4.5} textAnchor="middle" fontSize="12.5" fontWeight="700" fill="#fffdf8">{mark.number} {WORD[mark.state]}</text>
      </g>
    </g>
  );
}

/** A tailor's tape hanging down the picture. */
function Tape({ x }: { x: number }) {
  const [top, height, w] = [VIEW.y - 400, VIEW.height + 800, 26];
  return (
    <g transform={`translate(${x.toFixed(1)} 0)`}>
      <rect x={-w / 2 + 4} y={top} width={w} height={height} fill="#16131c" opacity="0.18" />
      <rect x={-w / 2} y={top} width={w} height={height} fill="#f7c600" />
      {Array.from({ length: Math.floor(height / 12) }, (_, i) => (
        <line key={i} x1={-w / 2} x2={-w / 2 + (i % 5 === 0 ? 13 : 7)} y1={top + i * 12} y2={top + i * 12} stroke="#16131c" strokeWidth={i % 5 === 0 ? 1.6 : 1} />
      ))}
      <g transform={`translate(0 ${VIEW.y + 452})`}>
        <circle r="21" fill="#16131c" />
        <path d="M-4 -6-10 0l6 6M4 -6 10 0 4 6" fill="none" stroke="#fffdf8" strokeWidth="2.6" strokeLinecap="round" strokeLinejoin="round" />
      </g>
    </g>
  );
}
