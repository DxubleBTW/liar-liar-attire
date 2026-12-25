"use client";
/** The dark blue room behind a page: a light that leans toward the pointer, and a few small squares in the air. */
import { useEffect, useRef, type CSSProperties } from "react";

/** x and y in percent, size in pixels, color, how clear it is, seconds for one round trip, and how far it drifts. */
const PIECES: readonly (readonly [number, number, number, string, number, number, number, number])[] = [
  [1.2, 22, 12, "#5a24ee", 0.8, 38, 18, 120], [2.2, 71, 8, "#ee1f8f", 0.6, 46, -14, -130], [0.6, 47, 9, "#0da557", 0.65, 45, 22, -70],
  [2.6, 90, 10, "#139fe8", 0.6, 52, -16, -90], [98.2, 14, 9, "#d6e4ff", 0.55, 43, -18, 110], [97, 55, 13, "#5a24ee", 0.8, 47, 14, -90],
  [98.8, 34, 8, "#ee1f8f", 0.65, 39, -20, 80], [96.8, 82, 11, "#139fe8", 0.65, 50, 16, -120], [97.6, 68, 7, "#0da557", 0.6, 55, -12, 60],
];

export function Room() {
  const light = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!window.matchMedia("(hover: hover) and (pointer: fine)").matches || window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    const at = { x: 0.16, y: 0.1 }, to = { ...at };
    let frame = 0, before = 0;
    const step = (now: number): void => {
      const dt = Math.min(0.05, (now - before) / 1000);
      before = now;
      const pull = 1 - Math.exp(-3 * dt);
      at.x += (to.x - at.x) * pull; at.y += (to.y - at.y) * pull;
      if (light.current) light.current.style.transform = `translate3d(${(at.x * window.innerWidth).toFixed(1)}px, ${(at.y * window.innerHeight).toFixed(1)}px, 0)`;
      frame = Math.abs(to.x - at.x) + Math.abs(to.y - at.y) > 0.002 ? requestAnimationFrame(step) : 0;
    };
    const move = (e: PointerEvent): void => {
      to.x = (e.clientX / window.innerWidth - 0.5) * 0.7; to.y = (e.clientY / window.innerHeight) * 0.7;
      if (!frame) { before = performance.now(); frame = requestAnimationFrame(step); }
    };
    window.addEventListener("pointermove", move, { passive: true });
    return () => { window.removeEventListener("pointermove", move); cancelAnimationFrame(frame); };
  }, []);
  return (
    <div className="room" aria-hidden="true">
      <div ref={light} className="room-light" style={{ transform: "translate3d(16vw, 10vh, 0)" }} />
      {PIECES.map(([x, y, size, tile, far, time, dx, dy], i) => (
        <i key={i} style={{ "--x": `${x}%`, "--y": `${y}%`, "--size": `${size}px`, "--tile": tile, "--far": far, "--time": `${time}s`, "--start": `${-i * 5}s`, "--dx": `${dx}px`, "--dy": `${dy}px` } as CSSProperties} />
      ))}
    </div>
  );
}
