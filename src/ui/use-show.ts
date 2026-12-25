"use client";
/** Steps through a short show once it is on screen. It stops at the end, when someone picks a step, and for reduced motion. */
import { useEffect, useRef, useState, type RefObject } from "react";

export interface Show<E extends HTMLElement> { box: RefObject<E | null>; at: number; playing: boolean; pick(n: number): void; toggle(): void }

export function useShow<E extends HTMLElement>(steps: number, stay: number): Show<E> {
  const box = useRef<E>(null);
  const [at, setAt] = useState(0);
  const [wanted, setWanted] = useState(true);
  const [seen, setSeen] = useState(false);
  useEffect(() => {
    if (!box.current || window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    const look = new IntersectionObserver(([entry]) => setSeen(entry!.isIntersecting), { threshold: 0.4 });
    look.observe(box.current);
    return () => look.disconnect();
  }, []);
  const playing = wanted && seen;
  useEffect(() => {
    if (!playing) return;
    const next = setTimeout(() => (at + 1 < steps ? setAt(at + 1) : setWanted(false)), stay);
    return () => clearTimeout(next);
  }, [playing, at, steps, stay]);
  return {
    box, at, playing,
    pick: (n) => { setWanted(false); setAt(n); },
    toggle: () => { if (playing) { setWanted(false); return; } if (at + 1 >= steps) setAt(0); setWanted(true); setSeen(true); },
  };
}
