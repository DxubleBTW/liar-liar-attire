"use client";
/** Links the rows of evidence to the big picture: point at a row, or tap it, and only its marks stay bright. */
import { useRef, type ReactNode, type SyntheticEvent } from "react";

export function Spotlight({ className, children }: { className: string; children: ReactNode }) {
  const box = useRef<HTMLDivElement>(null);
  const point = (e: SyntheticEvent): void => {
    const lights = (e.target as Element).closest<HTMLElement>("[data-lights]")?.dataset.lights?.split(" ") ?? [];
    const picture = box.current?.querySelector(".proof");
    if (!picture) return;
    let lit = 0;
    picture.querySelectorAll<SVGGElement>("[data-light]").forEach((g) => { const on = lights.includes(g.dataset.light!); g.toggleAttribute("data-lit", on); if (on) lit++; });
    picture.toggleAttribute("data-pointing", lit > 0);
  };
  return <div ref={box} className={className} onPointerOver={point} onPointerLeave={point} onFocus={point} onClick={point}>{children}</div>;
}
