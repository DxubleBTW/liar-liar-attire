"use client";
/** Changes a picture behind a wave of 28 squares, the way the first page changes scenes. */
import { useCallback, useEffect, useRef, useState, type CSSProperties, type ReactNode } from "react";

const INKS = ["#5a24ee", "#ee1f8f", "#139fe8", "#10131f", "#0da557", "#d6e4ff"];
const COLS = 4, ROWS = 7;
/** The squares cover everything after this many milliseconds. */
const COVERED = 330;

/** `change` runs the given update once the squares cover the picture, or at once for people who asked for less motion. */
export function useWipe(): { change: (update: () => void) => void; squares: ReactNode } {
  const [wave, setWave] = useState(0);
  const timers = useRef<ReturnType<typeof setTimeout>[]>([]);
  useEffect(() => () => timers.current.forEach(clearTimeout), []);
  const change = useCallback((update: () => void) => {
    timers.current.forEach(clearTimeout);
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) { update(); return; }
    setWave((n) => n + 1);
    timers.current = [setTimeout(update, COVERED), setTimeout(() => setWave(0), 1000)];
  }, []);
  const squares = wave ? (
    <span key={wave} aria-hidden="true" className="wipe" style={{ "--cols": COLS, "--rows": ROWS } as CSSProperties}>
      {Array.from({ length: COLS * ROWS }, (_, i) => <span key={i} style={{ "--n": (i % COLS) + Math.floor(i / COLS), "--tile": INKS[(i * 5 + Math.floor(i / COLS)) % 6] } as CSSProperties} />)}
    </span>
  ) : null;
  return { change, squares };
}
