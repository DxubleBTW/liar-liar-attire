import { describe, expect, it } from "vitest";
import { AuditSchema, type Audit, type Mode } from "@/core/domain";
import { auditToJson, rowsToCsv, type ExportRow } from "@/core/export";

const row = (overrides: Partial<ExportRow> = {}): ExportRow => ({
  product: "Blue tee",
  person: "Model A",
  attempt: 1,
  status: "done",
  ourVerdict: "warn",
  finalVerdict: "safe",
  overrideNote: "",
  check: "color",
  outcome: "changed",
  severity: "minor",
  headline: "The blue is a little darker.",
  measured: 4.2,
  expected: 0,
  unit: "delta-e",
  confidence: 0.9,
  mode: "simulated",
  capturedAt: "2026-12-24T07:00:00.000Z",
  latencyMs: 1500,
  ...overrides,
});

const audit = (mode: Mode): Audit =>
  AuditSchema.parse({
    schema: 1,
    id: "audit-1",
    name: "Winter range",
    createdAt: "2026-12-24T07:00:00.000Z",
    mode,
    shirt: { id: "grid", version: "1", seed: 7 },
    thresholdsVersion: "t1",
    productIds: ["p1"],
    personIds: ["m1"],
    runs: [],
    overrides: {},
    baselineId: null,
  });

const lines = (csv: string): string[] => csv.split("\r\n");

describe("rowsToCsv", () => {
  it("starts with a header row of plain-English column names", () => {
    const [header] = lines(rowsToCsv([]));
    expect(header).toBe(
      "Product,Person,Try,Try status,Our verdict,Final verdict,Override note,Check,Outcome,Severity,Finding," +
        "Measured,Expected,Unit,Confidence,Source,Captured at,Try-on time (ms)",
    );
  });

  it("ends every line with CRLF and has no bare line feeds", () => {
    const csv = rowsToCsv([row(), row()]);
    expect(csv.endsWith("\r\n")).toBe(true);
    expect(lines(csv)).toHaveLength(4);
    expect(csv.replaceAll("\r\n", "")).not.toMatch(/[\r\n]/);
  });

  it("writes one cell per column for each row", () => {
    const [header, first] = lines(rowsToCsv([row()]));
    expect(first?.split(",")).toHaveLength(header?.split(",").length ?? 0);
  });

  it("quotes cells holding commas, quotes or line breaks and doubles inner quotes", () => {
    const csv = rowsToCsv([row({ headline: 'Says "slim", fits loose\nsee photo' })]);
    expect(csv).toContain('"Says ""slim"", fits loose\nsee photo"');
  });

  it("leaves plain text cells unquoted", () => {
    const [, first] = lines(rowsToCsv([row()]));
    expect(first?.startsWith("Blue tee,Model A,1,done,warn,safe,,color,changed,minor,")).toBe(true);
  });

  it.each(["=SUM(A1)", "+1", "-1", "@cmd", "\tx", "\rx"])(
    "puts a single quote before a text cell starting with %j so spreadsheets do not run it",
    (text) => {
      const csv = rowsToCsv([row({ overrideNote: text })]);
      const cell = /[\r\n",]/.test(`'${text}`) ? `"'${text}"` : `'${text}`;
      expect(csv).toContain(`,${cell},`);
    },
  );

  it("writes numbers as plain numbers, negatives included, and null as an empty cell", () => {
    const [, first] = lines(rowsToCsv([row({ measured: -3.5, expected: null, confidence: 1, latencyMs: 0 })]));
    const cells = first?.split(",") ?? [];
    expect(cells[11]).toBe("-3.5");
    expect(cells[12]).toBe("");
    expect(cells[14]).toBe("1");
    expect(cells[17]).toBe("0");
  });

  it.each<[Mode, string]>([
    ["simulated", "Simulated"],
    ["replay", "Replay of a real Clothsy result"],
    ["live", "Live Clothsy result"],
  ])("writes the %s mode as %j", (mode, label) => {
    const [, first] = lines(rowsToCsv([row({ mode })]));
    expect(first?.split(",")[15]).toBe(label);
  });
});

describe("auditToJson", () => {
  it("writes pretty JSON with the product name, export time, audit and rows", () => {
    const a = audit("live");
    const json = auditToJson(a, [row({ mode: "live" })], "2026-12-24T08:00:00.000Z");
    expect(json).toContain("\n  ");
    const parsed: unknown = JSON.parse(json);
    expect(parsed).toEqual({
      product: "Liar Liar Attire",
      exportedAt: "2026-12-24T08:00:00.000Z",
      notice: "Real Clothsy try-on results. Images are AI-generated.",
      audit: a,
      rows: [row({ mode: "live" })],
    });
  });

  it("warns that simulated results say nothing about Clothsy", () => {
    const parsed: unknown = JSON.parse(auditToJson(audit("simulated"), [], "2026-12-24T08:00:00.000Z"));
    expect(parsed).toMatchObject({ notice: "Simulated results. They say nothing about how accurate Clothsy is." });
  });

  it("marks replayed results as real AI-generated Clothsy results", () => {
    const parsed: unknown = JSON.parse(auditToJson(audit("replay"), [], "2026-12-24T08:00:00.000Z"));
    expect(parsed).toMatchObject({ notice: "Real Clothsy try-on results. Images are AI-generated." });
  });
});
