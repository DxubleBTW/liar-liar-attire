/** The command the web app prints for rechecking a paid check must be one the tool accepts. */
import { describe, expect, it } from "vitest";
import { recheckCommand } from "@/core/recheck";
import { liveAuditId, parseLiveCheckArgs } from "@/cli/live-check";

const plan = { name: "Spring", productIds: ["halfmoon-logo-tee", "harbor-stripe-tee"], personIds: ["m1", "m2"], repeats: 2 };
const runs = [{ repeat: 1 }, { repeat: 2 }];
/** Splits the command the way a shell does, for the simple quotes it uses. */
const argsOf = (command: string): string[] => (command.split(" -- ")[1]!.match(/"[^"]*"|\S+/g) ?? []).map((a) => a.replace(/^"|"$/g, ""));

describe("recheckCommand", () => {
  it("is accepted by live-check and keeps the products, people and repeats", () => {
    const parsed = parseLiveCheckArgs(argsOf(recheckCommand({ id: liveAuditId(plan), ...plan, runs })!));
    expect(parsed).toMatchObject({ productIds: plan.productIds, personIds: plan.personIds, repeats: 2, round: 2, baselineId: liveAuditId(plan), go: false, approved: false });
  });

  it("moves on one round each time, so new pictures are bought and no check is compared with itself", () => {
    const first = parseLiveCheckArgs(argsOf(recheckCommand({ id: liveAuditId(plan), ...plan, runs })!));
    const second = parseLiveCheckArgs(argsOf(recheckCommand({ id: liveAuditId(first), ...plan, runs })!));
    expect(second.round).toBe(3);
    expect(liveAuditId(second)).not.toBe(liveAuditId(first));
    expect(second.baselineId).toBe(liveAuditId(first));
  });

  it("gives no command after the last round", () => {
    expect(recheckCommand({ id: liveAuditId({ ...plan, round: 99 }), ...plan, runs })).toBeNull();
  });
});
