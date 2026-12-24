import { describe, expect, it } from "vitest";
import { confirmSpend, costOf, moneyLines, readSettings, type Cost } from "@/cli/live-session";
import { createPollPacer, MAX_POLLS_PER_MINUTE, pollGap } from "@/cli/poll-pace";
import { POLL_MS } from "@/cli/first-live-test";
import type { ImageInput, TryOnRequest } from "@/server/contracts";
import { createLedger } from "@/server/ledger";
import { requestKey } from "@/server/providers/request-key";
import { createMemoryStore } from "@/server/store/memory-store";
import { busiestMinute, fakeClock, fakeTerminal } from "./fakes";

const image = (hash: string): ImageInput => ({ bytes: new Uint8Array([1]), mime: "image/jpeg", hash });
const request = (title: string): TryOnRequest => ({
  personId: "p1", garment: { kind: "test-shirt", id: "blocks" }, repeat: 1, person: image("a".repeat(64)), garmentImage: image("b".repeat(64)), title, purpose: "demo",
});
const result = (image: string) => ({ image, mime: "image/jpeg" as const, capturedAt: "2026-12-20T10:00:00.000Z", latencyMs: 1000 });

describe("costOf", () => {
  it("counts discarded entries and reserved entries without a try-on as may cost", async () => {
    const ledger = createLedger(createMemoryStore().records, { budget: 100 });
    const [fresh, spent, running, cutOff, refunded, discarded] = ["fresh", "spent", "running", "cut-off", "refunded", "discarded"].map(request);
    if (!fresh || !spent || !running || !cutOff || !refunded || !discarded) throw new Error("six requests expected");

    await ledger.reserve(requestKey(spent), "demo");
    await ledger.attachTryOn(requestKey(spent), { attempt: 1, tryOnId: "t-spent" });
    await ledger.settle(requestKey(spent), result("c".repeat(64)));
    await ledger.reserve(requestKey(running), "demo");
    await ledger.attachTryOn(requestKey(running), { attempt: 1, tryOnId: "t-running" });
    // A create that was cut off: reserved, and nobody knows whether Clothsy started it.
    await ledger.reserve(requestKey(cutOff), "demo");
    await ledger.reserve(requestKey(refunded), "demo");
    await ledger.refund(requestKey(refunded), { attempt: 1, tryOnId: null });
    await ledger.reserve(requestKey(discarded), "demo");
    await ledger.attachTryOn(requestKey(discarded), { attempt: 1, tryOnId: "t-discarded" });
    await ledger.settle(requestKey(discarded), result("d".repeat(64)));
    await ledger.discard("d".repeat(64));

    expect(await costOf([fresh, spent, running, cutOff, refunded, discarded], ledger)).toEqual({ total: 6, toPay: 4, unsure: 1 });
  });
});

describe("the price in the plan and the question", () => {
  const settings = readSettings({ CLOTHSY_API_KEY: "k", LIVE_TRYON_ENABLED: "yes", LIVE_CREDIT_BUDGET: "100" }, process.cwd());
  const lines = async (cost: Cost, budget = 100): Promise<{ lines: string[]; stoppers: string[] }> => {
    const stoppers: string[] = [];
    const ledger = createLedger(createMemoryStore().records, { budget });
    const out = await moneyLines({ cost, purpose: "demo", settings: { ...settings, budget }, ledger, approved: true, approvalNeeded: false, stoppers });
    return { lines: out, stoppers };
  };

  it("says how many credits may already be paid", async () => {
    const { lines: out } = await lines({ total: 3, toPay: 2, unsure: 1 });
    expect(out.slice(0, 2)).toEqual(["Cost: 2 credits. 1 of the 3 try-ons are already paid for and will not be paid again.", "1 of these may already be paid. If so, Clothsy charges nothing more."]);
  });

  it("says nothing will be spent when nothing can be charged", async () => {
    const { lines: out } = await lines({ total: 2, toPay: 0, unsure: 0 });
    expect(out[0]).toBe("Cost: 0 credits. All 2 try-ons are already paid for, so nothing will be spent.");
  });

  it("checks the budget only for credits the ledger does not count yet", async () => {
    // The unsure credit is already counted as used by the ledger, so only 1 new credit must fit.
    expect((await lines({ total: 2, toPay: 2, unsure: 1 }, 1)).stoppers).toEqual([]);
    expect((await lines({ total: 2, toPay: 2, unsure: 0 }, 1)).stoppers).toEqual(["This needs 2 credits but only 1 are left in total."]);
  });

  it("asks for the most that can be charged, never 0", async () => {
    const terminal = fakeTerminal({ answers: ["yes"] });
    expect(await confirmSpend(terminal, { total: 2, toPay: 2, unsure: 2 }, [])).toBe(true);
    expect(terminal.questions).toEqual(["Type yes to spend up to 2 credits: "]);
    const plain = fakeTerminal({ answers: ["yes"] });
    expect(await confirmSpend(plain, { total: 1, toPay: 1, unsure: 0 }, [])).toBe(true);
    expect(plain.questions).toEqual(["Type yes to spend 1 credit: "]);
  });

  it("goes on without a question when nothing will be spent, even with no person at the terminal", async () => {
    const terminal = fakeTerminal({ interactive: false });
    expect(await confirmSpend(terminal, { total: 2, toPay: 0, unsure: 0 }, [])).toBe(true);
    expect(terminal.questions).toEqual([]);
    expect(terminal.lines).toContain("Nothing will be spent, so there is nothing to confirm.");
  });

  it("still stops on a stopper when nothing will be spent", async () => {
    const terminal = fakeTerminal();
    expect(await confirmSpend(terminal, { total: 2, toPay: 0, unsure: 0 }, ["No Clothsy key is set."])).toBe(false);
    expect(terminal.questions).toEqual([]);
  });
});

describe("poll pacing", () => {
  it("waits POLL_MS per running try-on, and at least POLL_MS", () => {
    expect([0, 1, 4].map(pollGap)).toEqual([POLL_MS, POLL_MS, 4 * POLL_MS]);
  });

  it("never lets more than 45 polls into any minute", async () => {
    const clock = fakeClock();
    const pacer = createPollPacer(clock);
    const times: number[] = [];
    // No gaps at all between rounds: only the pacer holds them back.
    for (let i = 0; i < 40; i++) {
      await pacer.room(4);
      for (let p = 0; p < 4; p++) times.push(clock.at);
    }
    expect(MAX_POLLS_PER_MINUTE).toBe(45);
    expect(busiestMinute(times)).toBeLessThanOrEqual(45);
    expect(times).toHaveLength(160);
  });
});
