import { describe, expect, it } from "vitest";
import { readTestShirt } from "@/core/detector/read-shirt";
import { createDesign, PALETTE, type Mark } from "@/core/shirt/design";
import { CALM } from "@/sim/changes";
import { dressDesign } from "@/sim/garments";
import { MANNEQUINS } from "../drawn/people";
import { renderGarmentTryOn, renderPerson } from "../drawn/render";
import { fillRect, read, finding, changed, states, row } from "./shirted";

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

  it.each([[0, "R5C1", "R5C2"], [1, "R5C3", "R5C4"]])("finds two squares that ran together into one long block, on person %i", (who, left, right) => {
    const design = createDesign("blocks");
    const { garment } = dressDesign(design, []);
    const [a, b] = [left, right].map((id) => design.marks.find((m) => m.id === id)!) as [Mark, Mark];
    const [margin, reach] = [7, 6];
    fillRect(garment, { x: a.rect.x + a.rect.w - reach, y: a.rect.y + margin, w: b.rect.x - a.rect.x - a.rect.w + 2 * reach, h: a.rect.h - 2 * margin }, PALETTE[a.color]);
    const image = renderGarmentTryOn(MANNEQUINS[who]!, garment, { seed: 2 }).image;
    expect(states(readTestShirt(image, design, renderPerson(MANNEQUINS[who]!, CALM, 2)), "changed")).toEqual([left, right]);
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
