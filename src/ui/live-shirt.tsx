"use client";
/** The test shirt with squares that can move. It leans toward the pointer, and its squares stand a little off the cloth. */
import Image from "next/image";
import { useEffect, useRef, type CSSProperties, type KeyboardEvent } from "react";
import type { Pose } from "./fib-poses";
import { COLS, SIDE, type Spot } from "./shirt-spots";

const pct = (v: number): string => `${(v * 100).toFixed(2)}%`;
const LEAN = 9;
/** Where the cloth ends in the picture of the empty shirt. */
const CLOTH_END = 0.902;

export interface LiveShirtProps {
  spots: readonly Spot[];
  /** Says what the drawing shows, for people who cannot see it. */
  label: string;
  pose(spot: Spot): Pose;
  /** Squares with a ring around them. */
  caught?: readonly number[];
  /** How far the hem moved, and how far the whole shirt slid down. Shares of the picture. */
  hem?: number;
  drop?: number;
  /** With this, every square is a button. One Tab stop, arrow keys move between the squares. */
  onTap?: (spot: Spot) => void;
}

export function LiveShirt({ spots, label, pose, caught = [], hem = 0, drop = 0, onTap }: LiveShirtProps) {
  const body = useRef<HTMLDivElement>(null);
  const buttons = useRef<(HTMLButtonElement | null)[]>([]);
  useEffect(() => {
    if (!window.matchMedia("(hover: hover) and (pointer: fine)").matches || window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    const at = { x: 0, y: 0 }, to = { x: 0, y: 0 };
    let frame = 0, before = 0;
    const step = (now: number): void => {
      const pull = 1 - Math.exp(-7 * Math.min(0.05, (now - before) / 1000));
      before = now;
      at.x += (to.x - at.x) * pull; at.y += (to.y - at.y) * pull;
      if (body.current) body.current.style.transform = `rotateX(${(-at.y * LEAN).toFixed(2)}deg) rotateY(${(at.x * LEAN * 1.6).toFixed(2)}deg)`;
      frame = Math.abs(to.x - at.x) + Math.abs(to.y - at.y) > 0.002 ? requestAnimationFrame(step) : 0;
    };
    const move = (e: PointerEvent): void => {
      const r = body.current?.getBoundingClientRect();
      if (!r) return;
      to.x = Math.max(-1, Math.min(1, (e.clientX - r.left - r.width / 2) / r.width)); to.y = Math.max(-1, Math.min(1, (e.clientY - r.top - r.height / 2) / r.height));
      if (!frame) { before = performance.now(); frame = requestAnimationFrame(step); }
    };
    window.addEventListener("pointermove", move, { passive: true });
    return () => { window.removeEventListener("pointermove", move); cancelAnimationFrame(frame); };
  }, []);

  const keys = (e: KeyboardEvent, i: number): void => {
    const by = { ArrowRight: 1, ArrowLeft: -1, ArrowDown: COLS, ArrowUp: -COLS }[e.key];
    const next = by === undefined ? undefined : buttons.current[i + by];
    if (!next) return;
    e.preventDefault();
    buttons.current.forEach((b) => { if (b) b.tabIndex = -1; });
    next.tabIndex = 0;
    next.focus();
  };

  return (
    <div className="live-shirt" {...(onTap ? { role: "group" } : { role: "img" })} aria-label={label}>
      <div ref={body} className="live-body">
        {/* Where the shirt should hang, left behind when it slides down. */}
        <Image src="/home/blank-tee.webp" alt="" width={1024} height={1024} sizes="(min-width: 64rem) 640px, 92vw" data-on={drop > 0} className="live-ghost" />
        <div className="live-worn" style={{ transform: `translateY(${pct(drop)})` }}>
          <Image src="/home/blank-tee.webp" alt="" width={1024} height={1024} sizes="(min-width: 64rem) 640px, 92vw" preload className="live-cloth" style={{ clipPath: `inset(0 0 ${pct(1 - CLOTH_END - hem)} 0)` }} />
          <svg viewBox="0 0 1000 1000" aria-hidden="true" className="live-bands">
            <path d="M940 262 953 262 885 424 863 422ZM41 266 55 266 135 422 113 424Z" />
            <rect x="207" y="842" width="580" height="25" style={{ transform: `translateY(${pct(hem)})` }} />
          </svg>
          {spots.map((s, i) => {
            const p = pose(s);
            const style = {
              left: pct(s.x), top: pct(s.y), width: pct(SIDE), "--tile": p.ink ?? s.ink, "--n": i, "--fall": `${((s.number * 37) % 90) - 45}deg`,
              transform: `translate(-50%, -50%) translate3d(${(((p.dx ?? 0) / SIDE) * 100).toFixed(1)}%, ${(((p.dy ?? 0) / (SIDE * 0.93)) * 100).toFixed(1)}%, var(--lift)) rotate(${p.turn ?? 0}deg) scaleX(${p.wide ?? 1})`,
            } as CSSProperties;
            const face = <span key={p.says ?? s.number} className={`live-face ${p.says ? "tile-turn" : ""}`}>{p.says ?? s.number}</span>;
            const look = `live-square ${s.color === "yellow" && !p.ink ? "text-night" : "text-white"}`;
            return onTap
              ? <button key={s.number} ref={(b) => { buttons.current[i] = b; }} type="button" tabIndex={i === 0 ? 0 : -1} data-gone={p.gone} aria-pressed={!p.gone} aria-label={`Square ${s.number}, ${s.color}`} onClick={() => onTap(s)} onKeyDown={(e) => keys(e, i)} className={look} style={style}>{face}</button>
              : <span key={s.number} aria-hidden="true" data-gone={p.gone} className={look} style={style}>{face}</span>;
          })}
          {spots.map((s) => <span key={s.number} aria-hidden="true" data-on={caught.includes(s.number)} className="live-ring" style={{ left: pct(s.x), top: pct(s.y), width: pct(SIDE * 1.34) }} />)}
        </div>
      </div>
      <span aria-hidden="true" className="live-floor" />
    </div>
  );
}
