import { describe, expect, it } from "vitest";
import { read, finding, changed, states, stripe } from "./striped";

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
