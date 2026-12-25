import type { Quad } from "@/core/domain";

export interface Focus { x: number; y: number; width: number; height: number }

/** The part of the picture around the test shirt, with room for sleeves and hem. The same person always has the same framing. */
export function focusOn(quads: readonly Quad[], width: number, height: number): Focus | null {
  if (quads.length < 6) return null;
  const xs = quads.flatMap((q) => q.map((p) => p.x));
  const ys = quads.flatMap((q) => q.map((p) => p.y));
  const [cx, cy] = [(Math.min(...xs) + Math.max(...xs)) / 2, (Math.min(...ys) + Math.max(...ys)) / 2];
  const h = Math.min(height, (Math.max(...ys) - Math.min(...ys)) * 1.95);
  const w = Math.min(width, h * 0.86);
  return { x: Math.max(0, Math.min(width - w, cx - w / 2)), y: Math.max(0, Math.min(height - h, cy - h * 0.46)), width: w, height: h };
}
