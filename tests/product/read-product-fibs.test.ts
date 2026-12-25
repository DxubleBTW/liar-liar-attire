import { describe, expect, it } from "vitest";
import { read, of, changed, calm } from "./dressed";

describe("known fibs on real products", () => {
  it("measures a hem that was cut short", () => {
    const length = of(read(calm, "everyday-ochre-tee", [{ kind: "short-hem", rows: 1.8 }]), "length");
    expect(length.outcome).toBe("changed");
    expect(length.measured).toBeGreaterThan(-19);
    expect(length.measured).toBeLessThan(-11);
  });
  it("sees a body that was slimmed", () => {
    const outline = of(read(calm, "halfmoon-logo-tee", [{ kind: "narrow", factor: 0.8 }]), "silhouette");
    expect(outline.outcome).toBe("changed");
    expect(outline.measured).toBeLessThan(-12);
  });
  it("sees fabric that changed color", () => {
    const color = of(read(calm, "everyday-ochre-tee", [{ kind: "color-shift", colors: "all", hue: 35, chroma: 1, light: 0 }]), "color");
    expect(color.outcome).toBe("changed");
    expect(color.headline).toContain("yellow");
  });
  it("sees that a print was swapped for plain fabric", () => {
    expect(changed(read(calm, "fern-print-top", [], "everyday-ochre-tee"))).toEqual(expect.arrayContaining(["print", "color"]));
  });
  it("sees that an emblem vanished", () => {
    const logo = of(read(calm, "halfmoon-logo-tee", [], "everyday-ochre-tee"), "logo");
    expect(logo.outcome).toBe("changed");
    expect(logo.severity).toBe("major");
  });
});
