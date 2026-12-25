import type { CheckId, Finding, MarkState, Reading } from "@/core/domain";
import { readStripes } from "@/core/detector/read-stripes";
import { createDesign } from "@/core/shirt/design";
import { CALM, type Harmless, type Lie } from "@/sim/changes";
import { MANNEQUINS } from "../drawn/people";
import { renderShirtTryOn } from "../drawn/render";

export const design = createDesign("stripes");
export const read = (who: number, lies: Lie[] = [], harmless: Partial<Harmless> = {}): Reading =>
  readStripes(renderShirtTryOn(MANNEQUINS[who]!, design, { lies, harmless: { ...CALM, ...harmless }, seed: who + 1 }).image, design);
export const finding = (reading: Reading, check: CheckId): Finding => reading.findings.find((f) => f.check === check)!;
export const changed = (reading: Reading): CheckId[] => reading.findings.filter((f) => f.outcome === "changed").map((f) => f.check);
export const states = (reading: Reading, state: MarkState): string[] => reading.marks.filter((m) => m.state === state).map((m) => m.id);
export const stripe = (row: number): string => `R${row + 1}C1`;
/** Stripes have no side edges or numbers, so these three are never answered. */
export const NEVER = ["width", "print", "numbers"] as const;
