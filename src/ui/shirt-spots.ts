/** Where each printed square of the test shirt sits on its picture, and what we know about it. */
import { createDesign, PALETTE, type InkColor } from "@/core/shirt/design";
import flat from "./shirt-squares.json";

export interface Spot { number: number; row: number; col: number; ink: string; color: string; x: number; y: number }
/** The side of a square, as a share of the picture. */
export const SIDE = flat.side;
export const COLS = 4;

const WORD: Record<InkColor, string> = { ink: "black", violet: "violet", sky: "sky blue", green: "green", yellow: "yellow", pink: "pink" };
export const SPOTS: readonly Spot[] = createDesign("blocks").marks.map((m, i) => ({ number: m.number, row: m.row, col: m.col, ink: PALETTE[m.color], color: WORD[m.color], x: flat.centers[i]![0]!, y: flat.centers[i]![1]! }));

const FROM_LEFT = ["first on the left", "second from the left", "second from the right", "last on the right"] as const;
export const placeOf = (s: Spot): string => `row ${s.row + 1}, ${FROM_LEFT[s.col]}`;
