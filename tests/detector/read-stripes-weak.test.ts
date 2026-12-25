import { describe, expect, it } from "vitest";
import { readStripes } from "@/core/detector/read-stripes";
import { createRaster } from "@/core/image/raster";
import { MANNEQUINS } from "../drawn/people";
import { renderPerson } from "../drawn/render";
import { design, read, finding, changed, states } from "./striped";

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
