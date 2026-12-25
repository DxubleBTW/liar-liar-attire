import { describe, expect, it } from "vitest";
import { readStripes } from "@/core/detector/read-stripes";
import { readTestShirt } from "@/core/detector/read-shirt";
import { type Harmless } from "@/sim/changes";
import { MANNEQUINS } from "../drawn/people";
import { renderShirtTryOn } from "../drawn/render";
import { design, read, finding, changed, states, NEVER } from "./striped";

describe("the stripes reader on an honest try-on", () => {
  it.each(MANNEQUINS.map((m, i) => [m.label, i] as const))("raises no alarm on %s", (_label, who) => {
    const reading = read(who);
    expect(changed(reading)).toEqual([]);
    expect(states(reading, "changed")).toEqual([]);
    expect(states(reading, "present").length).toBeGreaterThanOrEqual(design.marks.length - 1);
  });

  it.each<[string, Partial<Harmless>]>([
    ["warm light", { warmth: 1 }],
    ["strong folds", { folds: 0.9 }],
    ["a hard shadow", { shadow: 0.9 }],
  ])("does not mistake %s for a fib", (_name, harmless) => {
    for (const who of [0, 1, 4]) expect(changed(read(who, [], harmless))).toEqual([]);
  });

  it("answers the same checks in the same shape as the square reader, and never passes what it cannot measure", () => {
    const reading = read(0);
    expect(reading.findings.map((f) => f.check)).toEqual(["marks", "order", "hem", "width", "print", "color", "numbers", "place"]);
    for (const check of NEVER) {
      expect(finding(reading, check).outcome).toBe("unchecked");
      expect(finding(reading, check).because.length).toBeGreaterThan(10);
    }
    expect(reading.marks.map((m) => m.id)).toEqual(design.marks.map((m) => m.id));
  });

  it("is what readTestShirt uses for the stripes design", () => {
    const image = renderShirtTryOn(MANNEQUINS[2]!, design, { seed: 3 }).image;
    const viaShirt = readTestShirt(image, design);
    const direct = readStripes(image, design);
    expect(viaShirt.findings).toEqual(direct.findings);
    expect(viaShirt.marks).toEqual(direct.marks);
  });
});
