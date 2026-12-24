import { describe, expect, it } from "vitest";
import { cell, compare, exportRows, matrix, speed, tally, verdictCounts } from "@/core/audit";
import { cellKey, type Run } from "@/core/domain";
import { rowsToCsv } from "@/core/export";
import { audit, CONTROL, done, failed, finding, override, PRODUCT, product, queued, reading, running, SHIRT, shirt, T1 } from "./make";

const [A, B, C, D, E] = ["tee-a", "tee-b", "tee-c", "tee-d", "tee-e"];

describe("matrix", () => {
  it("has one cell per product and person, products outside, people inside", () => {
    const cells = matrix(audit({ productIds: [A, B, C], personIds: ["m1", "m2"], runs: [] }));
    expect(cells.map((c) => c.key)).toEqual([`${A}~m1`, `${A}~m2`, `${B}~m1`, `${B}~m2`, `${C}~m1`, `${C}~m2`]);
    expect(cells.map((c) => [c.productId, c.personId])).toEqual([[A, "m1"], [A, "m2"], [B, "m1"], [B, "m2"], [C, "m1"], [C, "m2"]]);
  });

  it("has no decision while a cell has no runs, or any of its runs is queued or running", () => {
    const a = audit({
      productIds: [A, B, C], personIds: ["m1"],
      runs: [queued("m1", PRODUCT(B)), running("m1", PRODUCT(C)), done("m1", PRODUCT(C), product(), { repeat: 2 })],
    });
    expect(matrix(a).map((c) => [c.decision, c.final])).toEqual([[null, null], [null, null], [null, null]]);
    expect(cell(a, C, "m1").runs.map((r) => r.id)).toEqual(["m1-tee-c-1", "m1-tee-c-2"]);
  });

  it("says check by hand when every run of a cell failed", () => {
    const c = cell(audit({ productIds: [A], personIds: ["m1"], runs: [failed("m1", PRODUCT(A)), failed("m1", PRODUCT(A), { repeat: 2 })] }), A, "m1");
    expect(c.decision).toEqual({ verdict: "check", reason: "There is no preview to judge.", nextStep: "Run this try-on again, or show the product photo.", shopperCaption: null });
    expect(c.final).toBe("check");
  });

  it("lets a hold win in final while our decision stays, and ignores approval of a pair without a picture", () => {
    const a = audit({
      productIds: [A, B], personIds: ["m1"], runs: [done("m1", PRODUCT(A), product())],
      overrides: { [cellKey(A, "m1")]: override("check"), [cellKey(B, "m1")]: override("safe") },
    });
    const [first, second] = matrix(a);
    expect([first!.decision?.verdict, first!.final, first!.override?.verdict]).toEqual(["safe", "check", "check"]);
    expect([second!.decision, second!.final]).toEqual([null, null]);
  });

  it("uses the finished test shirt of the same person and nobody else's", () => {
    const gap = product({ length: "unchecked" });
    const a = audit({
      productIds: [A], personIds: ["m1", "m2", "m3"],
      runs: [done("m1", SHIRT, shirt()), failed("m2", SHIRT), done("m1", PRODUCT(A), gap), done("m2", PRODUCT(A), gap), done("m3", PRODUCT(A), gap)],
    });
    expect(matrix(a).map((c) => c.final)).toEqual(["warn", "check", "check"]);
  });
});

describe("compare", () => {
  const baseline = audit({
    id: "audit-before", productIds: [A, B, C, D], personIds: ["m1"],
    runs: [done("m1", PRODUCT(A), product()), done("m1", PRODUCT(B), product({ length: "major" })), done("m1", PRODUCT(C), product({ print: "minor" })), done("m1", PRODUCT(D), product())],
    overrides: { [cellKey(C, "m1")]: override("check") },
  });
  const current = audit({
    id: "audit-after", productIds: [A, B, C, E], personIds: ["m1"],
    runs: [done("m1", PRODUCT(A), product({ color: "major" })), done("m1", PRODUCT(B), product({ length: "minor" })), done("m1", PRODUCT(C), product({ print: "minor" })), done("m1", PRODUCT(E), product({ logo: "unchecked" }))],
    overrides: { [cellKey(A, "m1")]: override("safe"), [cellKey(C, "m1")]: override("safe") },
  });

  it("gives worse, better, same, new and gone, in matrix order with gone cells last", () => {
    expect(compare(baseline, current).map((d) => [d.key, d.before, d.after, d.drift])).toEqual([
      [`${A}~m1`, "safe", "check", "worse"],
      [`${B}~m1`, "check", "warn", "better"],
      [`${C}~m1`, "warn", "warn", "same"],
      [`${E}~m1`, null, "check", "new"],
      [`${D}~m1`, "safe", null, "gone"],
    ]);
  });

  it("lists only the checks whose outcome changed, with both findings", () => {
    const drifts = compare(baseline, current);
    expect(drifts[0]!.changes).toEqual([{ check: "color", before: finding("color", "ok"), after: finding("color", "major") }]);
    // Major to minor is still "changed", so the outcome did not change.
    expect(drifts.map((d) => d.changes.length)).toEqual([1, 0, 0, 0, 0]);
  });

  it("compares our verdicts and ignores overrides on either side", () => {
    const [a, , c] = compare(baseline, current);
    expect([a!.after, a!.drift]).toEqual(["check", "worse"]);
    expect([c!.before, c!.after, c!.drift]).toEqual(["warn", "warn", "same"]);
  });
});

describe("speed", () => {
  const runs = (latencies: number[]): Run[] => latencies.map((ms, i) => done("m1", PRODUCT(A), product(), { repeat: i + 1, latencyMs: ms }));

  it("gives the median, the slowest and the sample size of finished runs only", () => {
    const a = audit({ productIds: [A], personIds: ["m1"], runs: [...runs([400, 100, 300, 200]), failed("m2", PRODUCT(A)), queued("m3", PRODUCT(A))] });
    expect(speed(a)).toEqual({ median: 250, slowest: 400, samples: 4 });
    expect(speed(audit({ productIds: [A], personIds: ["m1"], runs: runs([900, 100, 500]) }))).toEqual({ median: 500, slowest: 900, samples: 3 });
  });

  it("is null when nothing finished", () => {
    expect(speed(audit({ productIds: [A], personIds: ["m1"], runs: [failed("m1", PRODUCT(A)), running("m1", SHIRT)] }))).toBeNull();
  });
});

describe("verdictCounts and tally", () => {
  it("counts final verdicts and waiting cells", () => {
    const a = audit({
      productIds: [A, B, C, D, E], personIds: ["m1"],
      runs: [done("m1", PRODUCT(A), product()), done("m1", PRODUCT(B), product({ color: "minor" })), done("m1", PRODUCT(C), product({ color: "major" })), queued("m1", PRODUCT(D)), done("m1", PRODUCT(E), product())],
      overrides: { [cellKey(E, "m1")]: override("check") },
    });
    expect(verdictCounts(matrix(a))).toEqual({ safe: 1, warn: 1, check: 2, waiting: 1 });
  });

  it("counts outcomes per check over finished runs of one kind", () => {
    const a = audit({
      productIds: [A, B], personIds: ["m1"],
      runs: [
        done("m1", SHIRT, shirt({ hem: "major", numbers: "unchecked" })), done("m1", CONTROL, shirt({ marks: "major" })),
        done("m1", PRODUCT(A), product({ color: "minor", logo: null })), done("m1", PRODUCT(B), product({ length: "unchecked" })),
        failed("m1", PRODUCT(A), { repeat: 2 }), queued("m1", PRODUCT(B), { repeat: 2 }),
      ],
    });
    expect(tally(a, "product")).toEqual([
      { check: "place", changed: 0, unchecked: 0, ok: 2 },
      { check: "color", changed: 1, unchecked: 0, ok: 1 },
      { check: "length", changed: 0, unchecked: 1, ok: 1 },
      { check: "silhouette", changed: 0, unchecked: 0, ok: 2 },
      { check: "print", changed: 0, unchecked: 0, ok: 2 },
      { check: "outfit", changed: 0, unchecked: 0, ok: 2 },
      { check: "logo", changed: 0, unchecked: 0, ok: 1 },
    ]);
    expect(tally(a, "test-shirt")).toEqual([
      { check: "marks", changed: 0, unchecked: 0, ok: 1 },
      { check: "order", changed: 0, unchecked: 0, ok: 1 },
      { check: "hem", changed: 1, unchecked: 0, ok: 0 },
      { check: "width", changed: 0, unchecked: 0, ok: 1 },
      { check: "print", changed: 0, unchecked: 0, ok: 1 },
      { check: "color", changed: 0, unchecked: 0, ok: 1 },
      { check: "numbers", changed: 0, unchecked: 1, ok: 0 },
      { check: "place", changed: 0, unchecked: 0, ok: 1 },
    ]);
  });
});

/** Strict RFC 4180 reader: a quote may only open a cell and must close it. */
function parseCsv(text: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let value = "";
  let i = 0;
  while (i < text.length) {
    const ch = text[i]!;
    if (ch === '"' && value === "") {
      i++;
      while (!(text[i] === '"' && text[i + 1] !== '"')) {
        if (i >= text.length) throw new Error("Unclosed quote");
        value += text[i];
        i += text[i] === '"' ? 2 : 1;
      }
      i++;
      if (i < text.length && text[i] !== "," && text[i] !== "\r") throw new Error(`Text after a closing quote at ${i}`);
    } else if (ch === ",") {
      row.push(value);
      value = "";
      i++;
    } else if (ch === "\r" && text[i + 1] === "\n") {
      row.push(value);
      rows.push(row);
      row = [];
      value = "";
      i += 2;
    } else if (ch === '"' || ch === "\n" || ch === "\r") {
      throw new Error(`Bare ${JSON.stringify(ch)} at ${i}`);
    } else {
      value += ch;
      i++;
    }
  }
  if (value !== "" || row.length > 0) throw new Error("Last line has no CRLF");
  return rows;
}

describe("exportRows through rowsToCsv", () => {
  const note = '=HYPERLINK("http://example.test","open"), then\na second line';
  const headline = 'Says "slim", fits loose\r\nsee photo';
  const a = audit({
    productIds: [A, B], personIds: ["m1"],
    runs: [
      done("m1", SHIRT, shirt()),
      done("m1", PRODUCT(A), reading([finding("color", "minor", { headline, measured: 6.5, expected: 0, tolerance: 4 }), finding("length", "ok")])),
      failed("m1", PRODUCT(A), { repeat: 2 }),
      queued("m1", PRODUCT(B)),
    ],
    overrides: { [cellKey(A, "m1")]: override("check", note) },
  });
  const names = { product: (id: string) => `Tee "${id}", navy`, person: (id: string) => `=${id}` };

  it("writes one row per finding, and one for each try without a picture", () => {
    expect(exportRows(a, names)).toEqual([
      {
        product: 'Tee "tee-a", navy', person: "=m1", attempt: 1, status: "done", ourVerdict: "check", finalVerdict: "check", overrideNote: note, check: "color", outcome: "changed", severity: "minor",
        headline, measured: 6.5, expected: 0, unit: "delta-e", confidence: 0.8, mode: "simulated", capturedAt: T1, latencyMs: 1000,
      },
      expect.objectContaining({ check: "length", outcome: "ok", overrideNote: note }),
      expect.objectContaining({ attempt: 2, status: "failed", check: null, headline: "It broke." }),
      expect.objectContaining({ product: 'Tee "tee-b", navy', status: "waiting", ourVerdict: null, finalVerdict: null }),
    ]);
  });

  it("survives commas, quotes, line breaks and text that starts with =", () => {
    const parsed = parseCsv(rowsToCsv(exportRows(a, names)));
    expect(parsed).toHaveLength(5);
    expect(new Set(parsed.map((r) => r.length))).toEqual(new Set([18]));
    expect(parsed[1]).toEqual([
      'Tee "tee-a", navy', "'=m1", "1", "done", "check", "check", `'${note}`, "color", "changed", "minor", headline, "6.5", "0", "delta-e", "0.8", "Simulated", T1, "1000",
    ]);
  });
});
