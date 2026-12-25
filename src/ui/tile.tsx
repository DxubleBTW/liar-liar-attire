/** One glossy square of the test shirt. It carries every number, tick and verdict on the site. */
import type { CSSProperties, ReactNode } from "react";

export type Tone = "good" | "note" | "ask" | "bad" | "blank" | "violet";

/** `ink` is a square's own printed color. Light ones get dark print. */
export function Tile({ tone = "blank", ink, className = "", children }: { tone?: Tone; ink?: string | undefined; className?: string; children: ReactNode }) {
  return <span className={`tile tile-${tone} ${ink === YELLOW ? "text-night" : ""} ${className}`} style={ink ? { "--tile": ink } as CSSProperties : undefined}>{children}</span>;
}
const YELLOW = "#f7c600";
