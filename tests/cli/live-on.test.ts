/** Turning on live checks for judges. The upload is a fake one, so nothing leaves this computer. */
import { describe, expect, it } from "vitest";
import { runLiveOff, runLiveOn, type Upload } from "@/cli/live-on";
import { createJudgeChecks } from "@/server/judge-checks";
import { createLedger } from "@/server/ledger";
import { createPhotoSource } from "@/server/photos";
import { createMemoryStore } from "@/server/store/memory-store";
import { FAKE_KEY, fakeTerminal, type FakeTerminal } from "./fakes";

type Secrets = Parameters<Upload>[0];
async function run(terminal: FakeTerminal, change: { env?: Record<string, string | undefined>; works?: boolean } = {}): Promise<{ exit: number; sent: Secrets[] }> {
  const sent: Secrets[] = [];
  const exit = await runLiveOn({
    terminal, env: change.env ?? { CLOTHSY_API_KEY: FAKE_KEY }, address: "https://shop.example", budget: 15,
    upload: (secrets) => {
      sent.push(secrets);
      return change.works ?? true;
    },
  });
  return { exit, sent };
}

describe("live:on", () => {
  it("sends the key and a new code after a typed yes, and prints the judge link but never the key", async () => {
    const terminal = fakeTerminal({ answers: ["yes"] });
    const { exit, sent } = await run(terminal);
    expect(exit).toBe(0);
    expect(sent).toHaveLength(1);
    const code = sent[0]!.LIVE_CHECK_CODE!;
    expect(sent[0]).toEqual({ CLOTHSY_API_KEY: FAKE_KEY, LIVE_CHECK_CODE: code });
    expect(terminal.text).toContain(`https://shop.example/audits/new#code=${code}`);
    expect(terminal.text).toContain("15 credits");
    expect(terminal.text).not.toContain(FAKE_KEY);

    const { records } = createMemoryStore();
    const judges = createJudgeChecks({ paid: true, code, records, ledger: createLedger(records, { budget: 15 }), photos: createPhotoSource({ uploads: null }), purpose: "demo", now: () => new Date() });
    expect(judges.offered && judges.fits(code.toLowerCase())).toBe(true);
  });

  it("makes another code every time", async () => {
    const codes = await Promise.all([1, 2, 3].map(async () => (await run(fakeTerminal({ answers: ["yes"] }))).sent[0]!.LIVE_CHECK_CODE));
    expect(new Set(codes).size).toBe(3);
  });

  it.each([
    ["any other answer", fakeTerminal({ answers: ["y"] }), {}],
    ["nobody at the terminal", fakeTerminal({ interactive: false, answers: ["yes"] }), {}],
    ["no key", fakeTerminal({ answers: ["yes"] }), { env: {} }],
  ])("sends nothing with %s", async (_why, terminal, change) => {
    expect(await run(terminal, change)).toEqual({ exit: 1, sent: [] });
    expect(terminal.text).not.toContain("#code=");
  });

  it("does not hand out a link when the upload failed", async () => {
    const terminal = fakeTerminal({ answers: ["yes"] });
    expect((await run(terminal, { works: false })).exit).toBe(1);
    expect(terminal.text).not.toContain("#code=");
  });
});

describe("live:off", () => {
  it("deletes the key and the code, and says so only when it worked", () => {
    const sent: Secrets[] = [];
    const off = (works: boolean): { exit: number; text: string } => {
      const terminal = fakeTerminal();
      const exit = runLiveOff({ terminal, address: "https://shop.example", upload: (secrets) => (sent.push(secrets), works) });
      return { exit, text: terminal.text };
    };
    expect(off(true)).toMatchObject({ exit: 0, text: expect.stringContaining("Off.") as string });
    expect(off(false)).toMatchObject({ exit: 1, text: expect.stringContaining("may still be on") as string });
    expect(sent[0]).toEqual({ CLOTHSY_API_KEY: null, LIVE_CHECK_CODE: null });
  });
});
