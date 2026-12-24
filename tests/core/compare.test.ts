import { describe, expect, it } from "vitest";
import type { Finding, MarkState, Outcome, Reading } from "@/core/domain";
import { SHIRT_CHECKS } from "@/core/domain";
import { compareDesigns, type DesignSample } from "@/core/shirt/compare";
import type { DesignId } from "@/core/shirt/design";

/** A reading with the given mark states and, in check order, the given outcomes. Missing outcomes are "unchecked". */
function reading(marks: readonly MarkState[], outcomes: readonly Outcome[]): Reading {
  return {
    kind: "test-shirt", thresholdsVersion: "test", imageWidth: 10, imageHeight: 10, measuredInMs: 0,
    marks: marks.map((state, i) => ({ id: `R${i + 1}C1`, number: i + 1, state, quad: null, colorError: null, note: "" })),
    findings: SHIRT_CHECKS.map((check, i): Finding => ({
      check, outcome: outcomes[i] ?? "unchecked", severity: "none", headline: "", because: "", measured: null, expected: null,
      tolerance: null, unit: "marks", confidence: 0, marks: [], regions: [],
    })),
  };
}
const sample = (designId: DesignId, marks: readonly MarkState[], outcomes: readonly Outcome[], personId = "m1"): DesignSample => ({ designId, personId, reading: reading(marks, outcomes) });

describe("compareDesigns", () => {
  it("scores each design over all its pictures", () => {
    const { ranking } = compareDesigns([
      sample("stripes", ["present", "present", "hidden", "missing"], ["ok", "changed", "ok", "unchecked"]),
      sample("stripes", ["present", "unreadable", "moved", "present"], ["ok", "ok"], "m2"),
    ]);
    expect(ranking).toEqual([{ designId: "stripes", pictures: 2, readable: 6 / 8, survived: 4 / 8, checksAnswered: 5 / 14 }]);
  });

  it("ranks by checks answered before readable marks, and ignores survival", () => {
    const { ranking, best } = compareDesigns([
      // Every mark readable and present, but only two checks answered.
      sample("grid", Array<MarkState>(10).fill("present"), ["ok", "ok"]),
      // Half the marks missing (a true fib), but five checks answered.
      sample("blocks", ["present", "missing", "present", "missing"], ["changed", "ok", "ok", "unchecked", "unchecked", "ok", "ok"]),
    ]);
    expect(ranking.map((r) => r.designId)).toEqual(["blocks", "grid"]);
    expect(ranking[0]!.survived).toBe(0.5);
    expect(best).toBe("blocks");
  });

  it("breaks a tie on checks answered by readable marks", () => {
    const { ranking } = compareDesigns([
      sample("blocks", ["present", "hidden"], ["ok"]),
      sample("stripes", ["present", "present"], ["ok"]),
    ]);
    expect(ranking.map((r) => r.designId)).toEqual(["stripes", "blocks"]);
  });

  it("picks no design when none keeps half its marks readable", () => {
    const result = compareDesigns([
      sample("blocks", ["hidden", "hidden", "present"], ["ok", "ok", "ok"]),
      sample("grid", ["unreadable", "unreadable", "present"], ["ok"]),
    ]);
    expect(result.best).toBeNull();
    expect(result.because).toContain("33 percent");
  });

  it("skips a design that answers more but cannot see, and says why", () => {
    const result = compareDesigns([
      sample("blocks", ["hidden", "hidden", "hidden", "present"], ["ok", "ok", "ok", "ok"]),
      sample("stripes", ["present", "present", "present", "present"], ["ok"]),
    ]);
    expect(result.ranking[0]!.designId).toBe("blocks");
    expect(result.best).toBe("stripes");
    expect(result.because).toContain('chosen over "blocks"');
  });

  it("explains the choice in one sentence with the real numbers", () => {
    const { because } = compareDesigns([
      sample("stripes", ["present", "present", "present", "hidden"], ["ok", "ok", "ok", "unchecked", "unchecked", "ok", "unchecked"]),
      sample("blocks", ["present", "present", "hidden", "hidden"], ["ok", "ok"]),
    ]);
    expect(because).toBe('"stripes" answered 57 percent of the checks and kept 75 percent of its marks readable over 1 picture, ahead of "blocks" at 29 percent and 50 percent.');
    expect(because.match(/\.\s/g)).toBeNull();
  });

  it("handles no pictures and a design with no marks", () => {
    expect(compareDesigns([])).toEqual({ ranking: [], best: null, because: "There are no pictures to compare." });
    const plain = compareDesigns([sample("plain", [], ["ok"])]);
    expect(plain.ranking[0]).toMatchObject({ readable: 0, survived: 0 });
    expect(plain.best).toBeNull();
  });
});
