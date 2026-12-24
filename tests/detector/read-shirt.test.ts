import { describe, expect, it } from "vitest";
import type { CheckId, Finding, MarkState, Reading } from "@/core/domain";
import { readTestShirt } from "@/core/detector/read-shirt";
import { createRaster } from "@/core/image/raster";
import { createDesign, type DesignId } from "@/core/shirt/design";
import { CALM, type Harmless, type Lie } from "@/sim/changes";
import { MANNEQUINS } from "@/sim/people";
import { renderPerson, renderShirtTryOn } from "@/sim/render";

const read = (who: number, lies: Lie[] = [], harmless: Partial<Harmless> = {}, id: DesignId = "blocks"): Reading => {
  const [body, design, all, seed] = [MANNEQUINS[who]!, createDesign(id), { ...CALM, ...harmless }, who + 1];
  return readTestShirt(renderShirtTryOn(body, design, { lies, harmless: all, seed }).image, design, renderPerson(body, all, seed));
};
const finding = (reading: Reading, check: CheckId): Finding => reading.findings.find((f) => f.check === check)!;
const changed = (reading: Reading): CheckId[] => reading.findings.filter((f) => f.outcome === "changed").map((f) => f.check);
const states = (reading: Reading, state: MarkState): string[] => reading.marks.filter((m) => m.state === state).map((m) => m.id);
const row = (n: number): string[] => [1, 2, 3, 4].map((c) => `R${n}C${c}`);

describe("an honest try-on", () => {
  it.each(MANNEQUINS.map((m, i) => [m.label, i] as const))("raises no alarm on %s", (_label, who) => {
    for (const id of ["blocks", "grid"] as const) {
      const reading = read(who, [], {}, id);
      expect(changed(reading)).toEqual([]);
      expect(states(reading, "present").length).toBeGreaterThanOrEqual(reading.marks.length * 0.95);
      // The fine grid's numbers are too small to read at this size, and we must say so instead of passing them.
      const unread = reading.findings.filter((f) => f.outcome !== "ok").map((f) => [f.check, f.outcome]);
      expect(unread).toEqual(id === "grid" ? [["numbers", "unchecked"]] : []);
    }
  });

  it.each<[string, Partial<Harmless>]>([
    ["strong folds", { folds: 0.9 }],
    ["warm light", { warmth: 1 }],
    ["cool light", { warmth: -1 }],
    ["uneven light", { gradient: 0.6 }],
    ["a hard shadow", { shadow: 0.9 }],
    ["an underexposed photo", { exposure: 0.62 }],
    ["soft focus", { blur: 1.8 }],
    ["noise", { noise: 7 }],
  ])("does not mistake %s for a fib", (_name, harmless) => {
    for (const who of [0, 1, 4]) expect(changed(read(who, [], harmless))).toEqual([]);
  });
});

describe("known fibs", () => {
  it("finds a short hem and says by how many printed rows", () => {
    for (const who of [0, 1, 2]) {
      const hem = finding(read(who, [{ kind: "short-hem", rows: 1.4 }]), "hem");
      expect(hem.outcome).toBe("changed");
      expect(hem.measured).toBeGreaterThan(-1.75);
      expect(hem.measured).toBeLessThan(-1.05);
    }
  });

  it.each([["beside", "R3C2", "R3C3"], ["below", "R4C2", "R5C2"]])("finds two squares that ran together, one %s the other", (_where, a, b) => {
    for (const id of ["blocks", "grid"] as const) {
      for (const who of [0, 1, 2]) {
        const reading = read(who, [{ kind: "joined-marks", a, b }], {}, id);
        expect(states(reading, "changed")).toEqual([a, b]);
        expect(finding(reading, "marks").outcome).toBe("changed");
      }
    }
  });

  it("finds a slimmed print from the shape of the squares", () => {
    const width = finding(read(1, [{ kind: "narrow", factor: 0.82 }]), "width");
    expect(width.outcome).toBe("changed");
    expect(width.measured).toBeGreaterThan(-25);
    expect(width.measured).toBeLessThan(-11);
  });

  it("finds a color shift in every ink", () => {
    expect(changed(read(3, [{ kind: "color-shift", colors: "all", hue: 24, chroma: 0.8, light: 0 }]))).toContain("color");
  });

  it("finds a color shift in one ink and points at the right squares", () => {
    const color = finding(read(0, [{ kind: "color-shift", colors: ["sky"], hue: 0, chroma: 0.45, light: 0.05 }]), "color");
    expect(color.outcome).toBe("changed");
    const design = createDesign("blocks");
    const sky = design.marks.filter((m) => m.color === "sky").map((m) => m.id);
    expect(color.marks.length).toBeGreaterThan(0);
    expect(color.marks.every((id) => sky.includes(id))).toBe(true);
  });

  it("reports an erased row as missing, not hidden", () => {
    const reading = read(3, [{ kind: "blank-row", row: 3 }]);
    expect(states(reading, "missing")).toEqual(row(4));
    expect(changed(reading)).toContain("marks");
  });

  it("notices when a row is gone and the rest closed up", () => {
    const reading = read(0, [{ kind: "closed-up-row", row: 2 }]);
    expect(states(reading, "missing")).toEqual(row(3));
    expect(changed(reading)).toContain("marks");
  });

  it("notices two swapped squares and names both", () => {
    const reading = read(1, [{ kind: "swapped-marks", a: "R2C1", b: "R5C3" }]);
    expect(states(reading, "moved").sort()).toEqual(["R2C1", "R5C3"]);
    expect(changed(reading)).toContain("order");
  });

  it("notices two swapped rows instead of smoothing them away", () => {
    const reading = read(4, [{ kind: "swapped-rows", a: 1, b: 4 }]);
    expect(changed(reading)).toContain("order");
    expect(states(reading, "moved").sort()).toEqual([...row(2), ...row(5)]);
  });

  it("notices a mirrored print", () => {
    expect(changed(read(0, [{ kind: "mirrored" }]))).toContain("order");
  });

  it("notices a warped print", () => {
    expect(changed(read(2, [{ kind: "warped-print", amount: 0.24, waves: 3 }]))).toContain("print");
  });
});

describe("weak evidence", () => {
  it("calls squares behind an arm hidden, and raises no alarm", () => {
    const reading = read(0, [], { arm: "waist" });
    expect(states(reading, "hidden").length).toBeGreaterThan(0);
    expect(states(reading, "missing")).toEqual([]);
    expect(changed(reading)).toEqual([]);
  });

  // Pale skin is nearly as bright as white fabric. An arm of any color must hide squares, never make them vanish.
  it.each(MANNEQUINS.map((m, i) => [m.label, i] as const))("does not take the arm of %s for bare fabric", (_label, who) => {
    for (const arm of ["waist", "chest"] as const) {
      const reading = read(who, [], { arm });
      expect(states(reading, "hidden").length).toBeGreaterThan(0);
      expect(states(reading, "missing")).toEqual([]);
      expect(finding(reading, "marks").outcome).not.toBe("changed");
    }
  });

  it("measures the hem from the right row when an arm cuts the top row in half", () => {
    expect(finding(read(3, [], { arm: "chest" }), "hem").outcome).toBe("ok");
  });

  it("does not blame the squares beside an arm for its shadow", () => {
    for (const who of [1, 4]) expect(finding(read(who, [], { arm: "waist", exposure: 0.7, warmth: -1, shadow: 0.9, folds: 0.6 }), "marks").outcome).not.toBe("changed");
  });

  it("does not call a number garbled when an arm covers half of it", () => {
    for (const who of [1, 4]) expect(finding(read(who, [], { arm: "waist" }), "numbers").outcome).not.toBe("changed");
  });

  it("still sees that squares are gone when the light is as warm as skin", () => {
    for (const who of [1, 4]) {
      const reading = read(who, [{ kind: "missing-marks", ids: ["R3C2", "R5C3"] }], { warmth: 1 });
      expect(states(reading, "missing")).toEqual(["R3C2", "R5C3"]);
    }
  });

  it("cannot check a hem that is out of the picture", () => {
    const reading = read(1, [], { cropBottom: 0.5 });
    expect(finding(reading, "hem").outcome).toBe("unchecked");
    expect(changed(reading)).toEqual([]);
  });

  it("checks nothing when there is no test shirt in the picture", () => {
    for (const image of [renderPerson(MANNEQUINS[0]!), createRaster(600, 900, [240, 240, 240, 255])]) {
      const reading = readTestShirt(image, createDesign("blocks"));
      expect(reading.findings.map((f) => f.outcome)).toEqual(Array(8).fill("unchecked"));
      expect(reading.findings.every((f) => f.because.length > 10)).toBe(true);
    }
  });

  it("never passes a check on a hopelessly blurred picture", () => {
    const reading = read(0, [], { blur: 14 });
    expect(reading.findings.some((f) => f.outcome === "ok")).toBe(false);
    expect(changed(reading)).toEqual([]);
  });
});
