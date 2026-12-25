import { describe, expect, it } from "vitest";
import { readTestShirt } from "@/core/detector/read-shirt";
import { createRaster } from "@/core/image/raster";
import { createDesign } from "@/core/shirt/design";
import { MANNEQUINS } from "../drawn/people";
import { renderPerson } from "../drawn/render";
import { read, finding, changed, states } from "./shirted";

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
