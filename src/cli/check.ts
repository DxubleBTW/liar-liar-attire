/**
 * A check for a shop's CI: reads an audit and fails the build when a preview got worse than its baseline,
 * or when a preview needs a hand check. Exit 0 passes, 1 fails, 2 means the input was wrong.
 */
import { parseArgs } from "node:util";
import { PRODUCTS } from "@/catalog/products";
import { compare, matrix, sameKind } from "@/core/audit";
import { AuditSchema, isDone, VERDICT_LABEL, type Audit, type Verdict } from "@/core/domain";
import { personName } from "@/core/people";
import { SAMPLE_FIRST, SAMPLE_UPDATE } from "@/sample";
import { createFileStore } from "@/server/store/file-store";
import { isName } from "@/server/store/memory-store";
import { readSettings } from "./live-session";
import { errorText, type Terminal } from "./terminal";

export interface CheckDeps {
  terminal: Terminal;
  env: Record<string, string | undefined>;
  cwd: string;
}

export type FailOn = "worse" | "check";

const USAGE = "Usage: npm run check:audit -- --audit <id> [--fail-on worse|check] [--json]";
const SAMPLES: Record<string, Audit> = { [SAMPLE_FIRST.id]: SAMPLE_FIRST, [SAMPLE_UPDATE.id]: SAMPLE_UPDATE };

export interface PreviewLine {
  productId: string;
  product: string;
  personId: string;
  person: string;
  /** The verdict that counts: a human decision if there is one, otherwise ours. Null while it has no result. */
  verdict: Verdict | null;
  decidedByHand: boolean;
  /** Our verdict in the baseline audit, when there is one. */
  before: Verdict | null;
  worse: boolean;
  needsCheck: boolean;
  notFinished: boolean;
  reason: string;
}

export interface CheckResult {
  audit: { id: string; name: string; mode: Audit["mode"] };
  baselineId: string | null;
  failOn: FailOn;
  previews: number;
  worse: number;
  needsCheck: number;
  notFinished: number;
  /** Pairs of the earlier audit that this one never asked for. */
  notCompared: number;
  lines: PreviewLine[];
  passed: boolean;
}

class WrongInput extends Error {}

const productName = (id: string): string => PRODUCTS.find((p) => p.id === id)?.name ?? id;
const isAuditId = (id: string): boolean => AuditSchema.shape.id.safeParse(id).success && isName(id);

async function loadAudit(id: string, deps: CheckDeps): Promise<Audit | null> {
  const sample = SAMPLES[id];
  if (sample) return sample;
  const raw = await createFileStore(readSettings(deps.env, deps.cwd).dataDir).records.read("audits", id);
  if (raw === null) return null;
  const parsed = AuditSchema.safeParse(raw);
  if (!parsed.success) throw new WrongInput(`Audit ${id} is damaged and cannot be read.`);
  return parsed.data;
}

/** Pure: what the check finds in an audit and its baseline. */
export function checkAudit(audit: Audit, baseline: Audit | null, failOn: FailOn): CheckResult {
  const drifts = new Map((baseline ? compare(baseline, audit) : []).map((d) => [d.key, d]));
  const lines = matrix(audit).flatMap((cell): PreviewLine[] => {
    const drift = drifts.get(cell.key);
    const worse = drift?.drift === "worse";
    const needsCheck = cell.final === "check";
    // A pair whose tries all failed has no picture either, so nobody can say it is fine. A person may still hold it back.
    const notFinished = cell.final === null || (cell.override === null && !cell.runs.some(isDone));
    if (!worse && !needsCheck && !notFinished) return [];
    return [{
      productId: cell.productId, product: productName(cell.productId), personId: cell.personId, person: personName(cell.personId),
      verdict: cell.final, decidedByHand: cell.override !== null, before: drift?.before ?? null, worse, needsCheck, notFinished,
      reason: cell.override?.note ?? cell.decision?.reason ?? "This preview has no result yet.",
    }];
  });
  const worse = lines.filter((l) => l.worse).length;
  const needsCheck = lines.filter((l) => l.needsCheck).length;
  const notFinished = lines.filter((l) => l.notFinished).length;
  const notCompared = [...drifts.values()].filter((d) => d.drift === "gone").length;
  // A preview with no result has not been checked by anyone, so nobody can say it is fine or no worse than before.
  const failed = (failOn === "worse" ? worse : needsCheck) + notFinished > 0;
  return {
    audit: { id: audit.id, name: audit.name, mode: audit.mode }, baselineId: baseline?.id ?? null, failOn,
    previews: matrix(audit).length, worse, needsCheck, notFinished, notCompared, lines, passed: !failed,
  };
}

function textLine(l: PreviewLine): string {
  const what = `${l.product} on ${l.person}`;
  const now = l.verdict ? `"${VERDICT_LABEL[l.verdict]}"` : "no result";
  if (l.notFinished) return `Not finished: ${what}. ${l.reason}`;
  const byHand = l.decidedByHand ? " (decided by hand)" : "";
  if (l.worse) {
    const was = l.before ? `"${VERDICT_LABEL[l.before]}"` : "no result";
    return `${l.needsCheck ? "Got worse, check by hand" : "Got worse"}: ${what} went from ${was} to ${now}${byHand}. ${l.reason}`;
  }
  return `Check by hand: ${what}${byHand}. ${l.reason}`;
}

function summaryLine(r: CheckResult): string {
  const compared = r.baselineId ? `${r.worse} got worse than ${r.baselineId}` : "no earlier audit to compare with";
  const unfinished = r.notFinished > 0 ? `, ${r.notFinished} not finished` : "";
  const partial = r.notCompared > 0 ? `, ${r.notCompared} from the earlier audit not checked this time` : "";
  return `Audit ${r.audit.id}: ${r.previews} previews, ${compared}, ${r.needsCheck} need a check by hand${unfinished}${partial}. ${r.passed ? "Passed" : "Failed"} (--fail-on ${r.failOn}).`;
}

export async function runCheck(args: readonly string[], deps: CheckDeps): Promise<number> {
  const json = args.includes("--json");
  const term = deps.terminal;
  try {
    const { values } = parseArgs({ args: [...args], options: { audit: { type: "string" }, "fail-on": { type: "string" }, json: { type: "boolean" } }, strict: true, allowPositionals: false });
    const id = values.audit ?? "";
    if (!isAuditId(id)) throw new WrongInput("Give the audit to check with --audit <id>.");
    const failOn = values["fail-on"] ?? "check";
    if (failOn !== "worse" && failOn !== "check") throw new WrongInput("--fail-on must be worse or check.");
    const audit = await loadAudit(id, deps);
    if (!audit) throw new WrongInput(`There is no audit ${id}.`);
    let baseline: Audit | null = null;
    if (audit.baselineId !== null) {
      baseline = isAuditId(audit.baselineId) ? await loadAudit(audit.baselineId, deps) : null;
      if (!baseline) throw new WrongInput(`The earlier audit ${audit.baselineId} that ${id} is compared with is gone, so nothing can be compared.`);
      if (!sameKind(baseline, audit)) throw new WrongInput(`The earlier audit ${audit.baselineId} is ${baseline.mode} and ${id} is ${audit.mode}, so they cannot be compared.`);
    }
    const result = checkAudit(audit, baseline, failOn);
    if (json) {
      term.out(JSON.stringify(result, null, 2));
    } else {
      if (audit.mode === "simulated") term.out("Note: this audit is simulated. It says nothing about how accurate Clothsy is.");
      for (const line of result.lines) term.out(textLine(line));
      term.out(summaryLine(result));
    }
    return result.passed ? 0 : 1;
  } catch (error) {
    const message = error instanceof WrongInput || error instanceof TypeError ? errorText(error) : `Could not read the audit: ${errorText(error)}`;
    if (json) term.out(JSON.stringify({ error: message }));
    else {
      term.err(message);
      term.err(USAGE);
    }
    return 2;
  }
}
