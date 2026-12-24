/** Ways a preview could look safer than its evidence. Each one was reproduced by an outside review before it was fixed. */
import { describe, expect, it } from "vitest";
import { capturedBetween, cell, compare, exportRows, leadRun, matrix } from "@/core/audit";
import { AuditSchema, cellKey, type Audit, type Override } from "@/core/domain";
import { checkAudit } from "@/cli/check";
import { SAMPLE_FIRST, SAMPLE_UPDATE } from "@/sample";
import { audit, done, failed, override, PRODUCT, product, queued, running, SHIRT, shirt } from "./make";

const LOGO_TEE = "halfmoon-logo-tee";
const PLAIN_TEE = "everyday-ochre-tee";
const LATER = "2026-12-24T15:00:00.000Z";

describe("a check that is missing from a saved result", () => {
  it("counts as not checked, even with a perfect test shirt", () => {
    const a = audit({ productIds: [LOGO_TEE], personIds: ["m1"], runs: [done("m1", SHIRT, shirt()), done("m1", PRODUCT(LOGO_TEE), product({ logo: null }))] });
    const c = cell(a, LOGO_TEE, "m1");
    expect(c.final).toBe("check");
    expect(c.decision?.reason).toContain("emblem");
  });

  it("counts for every try, not only the first", () => {
    const a = audit({ productIds: [LOGO_TEE], personIds: ["m1"], runs: [done("m1", PRODUCT(LOGO_TEE), product()), done("m1", PRODUCT(LOGO_TEE), product({ length: null }), { repeat: 2 })] });
    expect(cell(a, LOGO_TEE, "m1").final).toBe("check");
  });

  it("does not ask for an emblem on a garment without one", () => {
    const a = audit({ productIds: [PLAIN_TEE], personIds: ["m1"], runs: [done("m1", PRODUCT(PLAIN_TEE), product({ logo: null }))] });
    expect(cell(a, PLAIN_TEE, "m1").final).toBe("safe");
  });

  it("leaves both sample checks as they were", () => {
    for (const sample of [SAMPLE_FIRST, SAMPLE_UPDATE]) expect(matrix(sample).filter((c) => c.decision?.reason.includes("saved result")).length).toBe(0);
  });
});

describe("a check whose pictures came from somewhere else than it says", () => {
  it("is refused, so a simulated picture can never sit in a live check", () => {
    const mixed: unknown = { ...audit({ productIds: [PLAIN_TEE], personIds: ["m1"], runs: [done("m1", PRODUCT(PLAIN_TEE), product())] }), mode: "live" };
    expect(AuditSchema.safeParse(mixed).success).toBe(false);
  });
});

describe("a person's decision", () => {
  const at = (verdict: Override["verdict"], when: string): Override => ({ ...override(verdict), at: when });
  const one = (runs: Audit["runs"], decision: Override): Audit => audit({ productIds: [PLAIN_TEE], personIds: ["m1"], runs, overrides: { [cellKey(PLAIN_TEE, "m1")]: decision } });

  it("cannot approve a preview that is not finished", () => {
    for (const run of [queued("m1", PRODUCT(PLAIN_TEE)), running("m1", PRODUCT(PLAIN_TEE))]) {
      const c = cell(one([run], at("safe", LATER)), PLAIN_TEE, "m1");
      expect([c.final, c.override, c.setAside?.verdict]).toEqual([null, null, "safe"]);
    }
  });

  it("stops counting as an approval when a newer picture arrives", () => {
    const c = cell(one([done("m1", PRODUCT(PLAIN_TEE), product({ print: "major" }), { finishedAt: LATER })], override("safe")), PLAIN_TEE, "m1");
    expect([c.final, c.override, c.setAside?.verdict]).toEqual(["check", null, "safe"]);
  });

  it("can always hold a preview back", () => {
    const c = cell(one([queued("m1", PRODUCT(PLAIN_TEE))], override("check")), PLAIN_TEE, "m1");
    expect([c.final, c.override?.verdict, c.setAside]).toEqual(["check", "check", null]);
  });
});

describe("a recheck that did not cover everything", () => {
  const before = audit({ id: "audit-before", productIds: [PLAIN_TEE, LOGO_TEE], personIds: ["m1"], runs: [done("m1", PRODUCT(PLAIN_TEE), product()), done("m1", PRODUCT(LOGO_TEE), product())] });

  it("says a pair is waiting, not gone, while its try-on runs", () => {
    const now = audit({ id: "audit-now", productIds: [PLAIN_TEE, LOGO_TEE], personIds: ["m1"], runs: [done("m1", PRODUCT(PLAIN_TEE), product()), queued("m1", PRODUCT(LOGO_TEE))] });
    expect(compare(before, now).map((d) => d.drift)).toEqual(["same", "waiting"]);
    expect(checkAudit(now, before, "worse")).toMatchObject({ passed: false, notFinished: 1, notCompared: 0 });
  });

  it("reports the earlier pairs it never looked at", () => {
    const now = audit({ id: "audit-now", productIds: [PLAIN_TEE], personIds: ["m1"], runs: [done("m1", PRODUCT(PLAIN_TEE), product())] });
    expect(checkAudit(now, before, "worse")).toMatchObject({ passed: true, worse: 0, notCompared: 1 });
  });
});

describe("several tries of one pair", () => {
  const a = audit({ productIds: [LOGO_TEE], personIds: ["m1"], runs: [done("m1", PRODUCT(LOGO_TEE), product()), done("m1", PRODUCT(LOGO_TEE), product({ logo: "major" }), { repeat: 2 }), failed("m1", PRODUCT(LOGO_TEE), { repeat: 3, failure: { message: "Too slow." } })] });

  it("shows the try behind the verdict first", () => {
    expect(leadRun(a, cell(a, LOGO_TEE, "m1"))?.repeat).toBe(2);
  });

  it("exports every try, the failed ones with their reason", () => {
    const rows = exportRows(a, { product: (id) => id, person: (id) => id });
    expect(rows.map((r) => r.attempt)).toEqual([1, 1, 1, 1, 1, 1, 1, 2, 2, 2, 2, 2, 2, 2, 3]);
    expect(rows.at(-1)).toMatchObject({ attempt: 3, status: "failed", check: null, outcome: null, headline: "Too slow.", capturedAt: null, latencyMs: null });
  });
});

it("exports the time a real picture was made, not the time we looked at it again", () => {
  const run = done("p1", PRODUCT(PLAIN_TEE), product(), { finishedAt: LATER });
  if (run.state.status !== "done") throw new Error("The builder makes finished runs.");
  const capturedAt = "2026-12-20T09:00:00.000Z";
  const live = AuditSchema.parse({ ...audit({ productIds: [PLAIN_TEE], personIds: ["p1"], runs: [] }), mode: "live", runs: [{ ...run, state: { ...run.state, source: { mode: "live", tryOnId: "t1", capturedAt } } }] });
  expect(exportRows(live, { product: (id) => id, person: (id) => id })[0]?.capturedAt).toBe(capturedAt);
});

describe("pairs without a picture on one side", () => {
  const pair = (runs: Audit["runs"]): Audit => audit({ productIds: [PLAIN_TEE], personIds: ["m1"], runs });
  const good = pair([done("m1", PRODUCT(PLAIN_TEE), product())]);
  const none = pair([failed("m1", PRODUCT(PLAIN_TEE))]);

  it("are never counted as compared, better, worse or the same", () => {
    for (const [before, after] of [[none, good], [good, none], [none, none]] as const) expect(compare(before, after)[0]?.drift).toBe("no-picture");
  });

  it("fail a build even when only worse previews should", () => {
    expect(checkAudit(none, good, "worse")).toMatchObject({ passed: false, worse: 0, notFinished: 1 });
  });

  it("cannot be approved", () => {
    const c = cell({ ...none, overrides: { [cellKey(PLAIN_TEE, "m1")]: { ...override("safe"), at: LATER } } }, PLAIN_TEE, "m1");
    expect([c.final, c.override]).toEqual(["check", null]);
  });
});

describe("checks of different kinds", () => {
  it("are never compared with each other", () => {
    const simulated = audit({ productIds: [PLAIN_TEE], personIds: ["m1"], runs: [done("m1", PRODUCT(PLAIN_TEE), product())] });
    expect(compare({ ...simulated, mode: "replay" }, simulated)).toEqual([]);
  });
});

describe("when real pictures were made", () => {
  it("comes from the pictures, not from the day of the check, and simulated pictures have no such date", () => {
    const base = audit({ productIds: [PLAIN_TEE], personIds: ["m1"], runs: [done("m1", PRODUCT(PLAIN_TEE), product()), done("m1", PRODUCT(PLAIN_TEE), product(), { repeat: 2 })] });
    expect(capturedBetween(base)).toBeNull();
    const dates = ["2026-12-22T09:00:00.000Z", "2026-12-20T09:00:00.000Z"];
    const saved: Audit = { ...base, mode: "replay", runs: base.runs.map((r, i) => (r.state.status === "done" ? { ...r, state: { ...r.state, source: { mode: "replay", tryOnId: `t${i}`, capturedAt: dates[i]! } } } : r)) };
    expect(capturedBetween(saved)).toEqual({ from: dates[1], to: dates[0] });
  });
});
