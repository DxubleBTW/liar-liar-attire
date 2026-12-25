import type { CheckId, Finding, MarkState, Reading } from "@/core/domain";
import { hexToRgb } from "@/core/image/color";
import { readTestShirt } from "@/core/detector/read-shirt";
import { createDesign, type DesignId } from "@/core/shirt/design";
import { CALM, type Harmless, type Lie } from "@/sim/changes";
import type { FlatGarment } from "@/sim/garments";
import { MANNEQUINS } from "../drawn/people";
import { renderPerson, renderShirtTryOn } from "../drawn/render";

export const read = (who: number, lies: Lie[] = [], harmless: Partial<Harmless> = {}, id: DesignId = "blocks"): Reading => {
  const [body, design, all, seed] = [MANNEQUINS[who]!, createDesign(id), { ...CALM, ...harmless }, who + 1];
  return readTestShirt(renderShirtTryOn(body, design, { lies, harmless: all, seed }).image, design, renderPerson(body, all, seed));
};
export const finding = (reading: Reading, check: CheckId): Finding => reading.findings.find((f) => f.check === check)!;
export const changed = (reading: Reading): CheckId[] => reading.findings.filter((f) => f.outcome === "changed").map((f) => f.check);
export const states = (reading: Reading, state: MarkState): string[] => reading.marks.filter((m) => m.state === state).map((m) => m.id);
export const row = (n: number): string[] => [1, 2, 3, 4].map((c) => `R${n}C${c}`);

/** Prints a plain rectangle of ink on a flat shirt. */
export function fillRect({ raster, scale }: FlatGarment, rect: { x: number; y: number; w: number; h: number }, ink: string): void {
  for (let y = Math.round(rect.y * scale); y < (rect.y + rect.h) * scale; y++) {
    for (let x = Math.round(rect.x * scale); x < (rect.x + rect.w) * scale; x++) raster.data.set([...hexToRgb(ink), 255], (y * raster.width + x) * 4);
  }
}
