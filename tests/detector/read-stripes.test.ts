import { describe, expect, it } from "vitest";
import type { CheckId, Finding, MarkState, Reading } from "@/core/domain";
import { readStripes } from "@/core/detector/read-stripes";
import { readTestShirt } from "@/core/detector/read-shirt";
import { createRaster } from "@/core/image/raster";
import { createDesign } from "@/core/shirt/design";
import { CALM, type Harmless, type Lie } from "@/sim/changes";
import { MANNEQUINS } from "@/sim/people";
import { renderPerson, renderShirtTryOn } from "@/sim/render";

const design = createDesign("stripes");
const read = (who: number, lies: Lie[] = [], harmless: Partial<Harmless> = {}): Reading =>
  readStripes(renderShirtTryOn(MANNEQUINS[who]!, design, { lies, harmless: { ...CALM, ...harmless }, seed: who + 1 }).image, design);
const finding = (reading: Reading, check: CheckId): Finding => reading.findings.find((f) => f.check === check)!;
const changed = (reading: Reading): CheckId[] => reading.findings.filter((f) => f.outcome === "changed").map((f) => f.check);
const states = (reading: Reading, state: MarkState): string[] => reading.marks.filter((m) => m.state === state).map((m) => m.id);
const stripe = (row: number): string => `R${row + 1}C1`;
/** Stripes have no side edges or numbers, so these three are never answered. */
const NEVER = ["width", "print", "numbers"] as const;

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

describe("the stripes reader on known fibs", () => {
  it("reports an erased stripe as missing", () => {
    const reading = read(3, [{ kind: "blank-row", row: 5 }]);
    expect(states(reading, "missing")).toEqual([stripe(5)]);
    expect(changed(reading)).toContain("marks");
  });

  it("notices when a stripe is gone and the rest closed up", () => {
    const reading = read(0, [{ kind: "closed-up-row", row: 4 }]);
    expect(states(reading, "missing")).toEqual([stripe(4)]);
    expect(changed(reading)).toContain("marks");
    expect(changed(reading)).toContain("order");
  });

  it("notices two swapped stripes and names both", () => {
    const reading = read(4, [{ kind: "swapped-rows", a: 1, b: 7 }]);
    expect(states(reading, "moved").sort()).toEqual([stripe(1), stripe(7)]);
    expect(changed(reading)).toContain("order");
  });

  it("notices a stripe printed twice", () => {
    const reading = read(1, [{ kind: "repeated-row", row: 3 }]);
    expect(changed(reading)).toContain("order");
    expect(finding(reading, "order").headline).toContain("Stripe 4");
  });

  it("finds a color shift in every ink", () => {
    expect(changed(read(3, [{ kind: "color-shift", colors: "all", hue: 24, chroma: 0.8, light: 0 }]))).toContain("color");
  });

  it("never calls a cut hem fine, and measures it where the cut is clear", () => {
    const hems = [0, 1, 2].map((who) => finding(read(who, [{ kind: "short-hem", rows: 1.4 }]), "hem"));
    // The reader admits it cannot tell on two of these three. Stripes are the weaker ruler for length: use blocks.
    expect(hems.map((h) => h.outcome)).not.toContain("ok");
    const caught = hems.filter((h) => h.outcome === "changed");
    expect(caught.length).toBeGreaterThanOrEqual(1);
    for (const hem of caught) {
      expect(hem.measured).toBeGreaterThan(-1.75);
      expect(hem.measured).toBeLessThan(-1.05);
    }
  });
});

describe("the stripes reader on weak evidence", () => {
  it("calls stripes behind an arm hidden, not missing", () => {
    const reading = read(0, [], { arm: "waist" });
    expect(states(reading, "hidden").length).toBeGreaterThan(0);
    expect(states(reading, "missing")).toEqual([]);
    expect(changed(reading)).toEqual([]);
  });

  // The brief asked for cropBottom 0.35. Worked out by hand from render.ts (not measured), the shirts end between
  // about 645 and 741 pixels down and a 0.35 crop keeps 749, so the hem stays in view. 0.5 keeps 576 and cuts it off.
  it("cannot check a hem that is out of the picture", () => {
    const reading = read(1, [], { cropBottom: 0.5 });
    expect(finding(reading, "hem").outcome).toBe("unchecked");
    expect(states(reading, "missing")).toEqual([]);
    expect(changed(reading)).toEqual([]);
  });

  it("checks nothing when there is no test shirt in the picture", () => {
    for (const image of [renderPerson(MANNEQUINS[0]!), createRaster(600, 900, [240, 240, 240, 255])]) {
      const reading = readStripes(image, design);
      expect(reading.findings.map((f) => f.outcome)).toEqual(Array(8).fill("unchecked"));
      expect(reading.findings.every((f) => f.because.length > 10)).toBe(true);
      expect(reading.marks.every((m) => m.state === "unreadable")).toBe(true);
    }
  });
});
