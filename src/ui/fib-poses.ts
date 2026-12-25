/** What each kind of fib does to the test shirt, for the moving drawing. It is a picture of the idea, not a measurement. */
import type { SHIRT_CHECKS } from "@/core/domain";
import type { Spot } from "./shirt-spots";

export type Fib = (typeof SHIRT_CHECKS)[number];
/** Moves are in shares of the picture, turns in degrees. */
export interface Pose { dx?: number; dy?: number; turn?: number; wide?: number; gone?: boolean; ink?: string; says?: string }
export interface Fibbed { pose(spot: Spot): Pose; caught: readonly number[]; says: string; hem?: number; drop?: number }

const PITCH = 0.0967, ROW = 0.0808;
const wobble = (n: number, k: number): number => Math.sin(n * 12.9898 + k * 78.233);

export const FIBS: Record<Fib, Fibbed> = {
  marks: { says: "Square 14 is gone.", caught: [14], pose: (s) => (s.number === 14 ? { gone: true } : {}) },
  order: { says: "6 and 11 traded places.", caught: [6, 11], pose: (s) => (s.number === 6 ? { dx: PITCH, dy: ROW } : s.number === 11 ? { dx: -PITCH, dy: -ROW } : {}) },
  hem: { says: "The shirt ends one row early.", caught: [], hem: -ROW, pose: (s) => (s.row === 6 ? { gone: true } : {}) },
  width: { says: "The print came back too narrow.", caught: [], pose: (s) => ({ dx: (0.4976 - s.x) * 0.24, wide: 0.76 }) },
  print: { says: "The squares no longer line up.", caught: [], pose: (s) => ({ dx: wobble(s.number, 1) * 0.014, dy: wobble(s.number, 2) * 0.012, turn: wobble(s.number, 3) * 13 }) },
  color: { says: "Every green square turned teal.", caught: [7, 9, 16, 17, 23], pose: (s) => (s.color === "green" ? { ink: "#0b7f95" } : {}) },
  numbers: { says: "12 came back as 18.", caught: [12], pose: (s) => (s.number === 12 ? { says: "18" } : {}) },
  place: { says: "The shirt hangs too low.", caught: [], drop: 0.085, pose: () => ({}) },
};
