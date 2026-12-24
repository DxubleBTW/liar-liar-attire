/**
 * CSV and JSON exports of an audit. Pure: no Node imports, safe to run in the browser.
 */
import type { Audit, CheckId, Mode, Outcome, Verdict } from "@/core/domain";

export interface ExportRow {
  product: string;
  person: string;
  /** 1 for the first try of this pair, 2 for the next. */
  attempt: number;
  status: "done" | "failed" | "waiting";
  /** Null while the pair is not finished. */
  ourVerdict: Verdict | null;
  finalVerdict: Verdict | null;
  overrideNote: string;
  /** Null, like every measured value below, for a try without a picture. */
  check: CheckId | null;
  outcome: Outcome | null;
  severity: string;
  headline: string;
  measured: number | null;
  expected: number | null;
  unit: string;
  confidence: number | null;
  mode: Mode;
  capturedAt: string | null;
  latencyMs: number | null;
}

/** Written out in full so nobody can mistake a simulated row for a real Clothsy result. */
const MODE_LABEL: Record<Mode, string> = {
  simulated: "Simulated",
  replay: "Replay of a real Clothsy result",
  live: "Live Clothsy result",
};

const NOTICE: Record<Mode, string> = {
  simulated: "Simulated results. They say nothing about how accurate Clothsy is.",
  replay: "Real Clothsy try-on results. Images are AI-generated.",
  live: "Real Clothsy try-on results. Images are AI-generated.",
};

type Cell = string | number | null;

const COLUMNS: ReadonlyArray<{ header: string; value: (row: ExportRow) => Cell }> = [
  { header: "Product", value: (r) => r.product },
  { header: "Person", value: (r) => r.person },
  { header: "Try", value: (r) => r.attempt },
  { header: "Try status", value: (r) => r.status },
  { header: "Our verdict", value: (r) => r.ourVerdict },
  { header: "Final verdict", value: (r) => r.finalVerdict },
  { header: "Override note", value: (r) => r.overrideNote },
  { header: "Check", value: (r) => r.check },
  { header: "Outcome", value: (r) => r.outcome },
  { header: "Severity", value: (r) => r.severity },
  { header: "Finding", value: (r) => r.headline },
  { header: "Measured", value: (r) => r.measured },
  { header: "Expected", value: (r) => r.expected },
  { header: "Unit", value: (r) => r.unit },
  { header: "Confidence", value: (r) => r.confidence },
  { header: "Source", value: (r) => MODE_LABEL[r.mode] },
  { header: "Captured at", value: (r) => r.capturedAt },
  { header: "Try-on time (ms)", value: (r) => r.latencyMs },
];

/** Text starting with one of these can run as a formula in Excel, Sheets or LibreOffice. */
const FORMULA_START = /^[=+\-@\t\r]/;
const NEEDS_QUOTES = /[",\r\n]/;

function textCell(text: string): string {
  const safe = FORMULA_START.test(text) ? `'${text}` : text;
  return NEEDS_QUOTES.test(safe) ? `"${safe.replaceAll('"', '""')}"` : safe;
}

function formatCell(cell: Cell): string {
  if (cell === null) return "";
  if (typeof cell === "number") return Number.isFinite(cell) ? String(cell) : "";
  return textCell(cell);
}

/** RFC 4180 CSV with CRLF line ends and a header row. */
export function rowsToCsv(rows: ExportRow[]): string {
  const lines = [
    COLUMNS.map((c) => textCell(c.header)).join(","),
    ...rows.map((row) => COLUMNS.map((c) => formatCell(c.value(row))).join(",")),
  ];
  return lines.map((line) => `${line}\r\n`).join("");
}

export function auditToJson(audit: Audit, rows: ExportRow[], exportedAt: string): string {
  return JSON.stringify(
    { product: "Liar Liar Attire", exportedAt, notice: NOTICE[audit.mode], audit, rows },
    null,
    2,
  );
}
