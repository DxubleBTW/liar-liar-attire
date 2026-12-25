import { describe, expect, it } from "vitest";
import { person, read, of, calm } from "./dressed";

describe("when the evidence is too weak", () => {
  it("cannot judge length when the picture ends above the hem", () => {
    expect(of(read(person(1, { cropBottom: 0.45 }), "everyday-ochre-tee"), "length").outcome).toBe("unchecked");
  });
  it("cannot judge anything without a test shirt for this person", () => {
    const r = read({ ...calm, calibration: null }, "harbor-stripe-tee");
    expect(r.findings.length).toBeGreaterThan(0);
    expect(r.findings.every((f) => f.outcome === "unchecked")).toBe(true);
  });
  it("does not use a warped test shirt as a ruler", () => {
    const bent = person(1, {}, [{ kind: "warped-print", amount: 0.6, waves: 3 }]);
    const r = read(bent, "harbor-stripe-tee");
    expect(of(r, "length").outcome).toBe("unchecked");
    expect(of(r, "print").outcome).toBe("unchecked");
  });
  it("finds the outline of a white test shirt on a light grey wall, where the photo shows what is wall", () => {
    const pale = person(1, { noise: 1, gradient: 0.05 }, [], ["#ebebed", "#e4e4e6"]);
    for (const id of ["harbor-stripe-tee", "halfmoon-logo-tee"] as const) expect(of(read(pale, id), "silhouette").outcome, id).toBe("ok");
    expect(of(read(pale, "halfmoon-logo-tee", [{ kind: "narrow", factor: 0.85 }]), "silhouette")).toMatchObject({ outcome: "changed" });
  });
  it("does not call an honest outline changed when the wall has the fabric's own color", () => {
    for (const wall of [["#f4efe2", "#f1ecde"], ["#fbfaf6", "#f6f5f1"]] as const) {
      const p = person(1, {}, [], wall);
      for (const id of ["boxy-block-tee", "harbor-stripe-tee"] as const) expect(of(read(p, id), "silhouette").outcome, id).not.toBe("changed");
      expect(of(read(p, "harbor-stripe-tee", [{ kind: "narrow", factor: 0.85 }]), "silhouette").outcome).toBe("changed");
    }
  });
});
