import { readdir, readFile } from "node:fs/promises";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { runFirstLiveTest } from "@/cli/first-live-test";
import { NOT_CONFIRMED } from "@/cli/live-session";
import { FALLBACK_ORDER } from "@/cli/report";
import { createLedger } from "@/server/ledger";
import { createFileStore } from "@/server/store/file-store";
import { FAKE_KEY, fakeClock, fakeClothsy, fakeTerminal, readyEnv, tempDir, toolDeps, type FakeClock, type FakeClothsy } from "./fakes";

const GO = ["--go", "--organizers-approved=yes"];

let dataDir: string;
let remove: () => Promise<void>;
let clock: FakeClock;
let fake: FakeClothsy;

beforeEach(async () => {
  ({ dir: dataDir, remove } = await tempDir());
  clock = fakeClock();
  fake = fakeClothsy(clock);
});
afterEach(async () => {
  await remove();
});

function run(args: string[], options: { env?: Record<string, string | undefined>; answers?: string[]; interactive?: boolean } = {}) {
  const terminal = fakeTerminal({ answers: options.answers ?? [], interactive: options.interactive ?? true });
  const done = runFirstLiveTest(args, toolDeps({ terminal, clock, env: options.env ?? readyEnv(dataDir), fake }));
  return { terminal, done };
}

const creditsUsed = async (): Promise<number> => (await createLedger(createFileStore(dataDir).records, { budget: 100 }).summary()).used;

describe("first live test: refusing", () => {
  it("prints the plan and refuses without a key, approval or switch, with this exact text", async () => {
    const { terminal, done } = run([], { env: { LIVE_CREDIT_BUDGET: "100", DATA_DIR: dataDir } });
    expect(await done).toBe(1);
    expect(terminal.lines.join("\n")).toBe(
      [
        "First live test with Clothsy",
        "Nothing has been sent yet.",
        "",
        "Photos:",
        "  Person A (p1): p1.jpg. Fictional AI-generated person, made with OpenAI built-in image generation in Codex on 2026-12-24.",
        "  Person C (p3): p3.jpg. Fictional AI-generated person, made with OpenAI built-in image generation in Codex on 2026-12-24.",
        "",
        "Garments:",
        "  blocks: White short-sleeve T-shirt printed with a grid of large numbered colored squares",
        "  grid: White short-sleeve T-shirt printed with a fine grid of numbered colored squares",
        "  stripes: White short-sleeve T-shirt with 13 wide horizontal stripes in different colors",
        "",
        "Cost: 6 credits for 6 try-ons.",
        'Credits: 0 of 100 used, 100 left. For "first-test": 0 of 6 used.',
        "Clothsy key present: no",
        "Live try-ons switched on: no",
        "Organizer approval: Not confirmed: ask the organizers whether AI-generated people may be sent",
        "",
        "Before this can be sent:",
        "  - No Clothsy key is set. Add CLOTHSY_API_KEY to the environment.",
        "  - Live try-ons are switched off. Set LIVE_TRYON_ENABLED=yes to switch them on.",
        "  - Run again with --organizers-approved=yes once the organizers have said yes.",
      ].join("\n"),
    );
    expect(fake.createCalls).toBe(0);
  });

  it("without --go only shows the plan, even when everything is ready", async () => {
    const { terminal, done } = run(["--organizers-approved=yes"]);
    expect(await done).toBe(0);
    expect(terminal.lines.at(-1)).toBe("Nothing was sent. Run again with --go to spend the credits.");
    expect(terminal.questions).toEqual([]);
    expect(fake.createCalls).toBe(0);
  });

  it("refuses without organizer approval and never asks", async () => {
    const { terminal, done } = run(["--go"]);
    expect(await done).toBe(1);
    expect(terminal.text).toContain(NOT_CONFIRMED);
    expect(terminal.lines).toContain("Stopped before spending anything:");
    expect(terminal.questions).toEqual([]);
    expect(fake.createCalls).toBe(0);
  });

  it("refuses without a key and never asks", async () => {
    const { terminal, done } = run(GO, { env: readyEnv(dataDir, { CLOTHSY_API_KEY: undefined }) });
    expect(await done).toBe(1);
    expect(terminal.lines).toContain("Clothsy key present: no");
    expect(terminal.text).toContain("No Clothsy key is set.");
    expect(terminal.questions).toEqual([]);
    expect(fake.createCalls).toBe(0);
  });

  it("refuses when stdin is not a terminal", async () => {
    const { terminal, done } = run(GO, { interactive: false, answers: ["yes"] });
    expect(await done).toBe(1);
    expect(terminal.text).toContain("needs a person at a terminal");
    expect(terminal.questions).toEqual([]);
    expect(fake.createCalls).toBe(0);
  });

  it('spends nothing when the answer is "no", or anything else', async () => {
    for (const answer of ["no", "y", "YES", ""]) {
      const { terminal, done } = run(GO, { answers: [answer] });
      expect(await done).toBe(1);
      expect(terminal.questions).toEqual(["Type yes to spend 6 credits: "]);
      expect(terminal.lines.at(-1)).toBe("Stopped. Nothing was spent.");
    }
    expect(fake.createCalls).toBe(0);
    expect(await creditsUsed()).toBe(0);
  });

  it("refuses before the question when the budget is too small", async () => {
    const { terminal, done } = run(GO, { env: readyEnv(dataDir, { LIVE_CREDIT_BUDGET: "3" }), answers: ["yes"] });
    expect(await done).toBe(1);
    expect(terminal.text).toContain("This needs 6 credits but only 3 are left in total.");
    expect(terminal.questions).toEqual([]);
    expect(fake.createCalls).toBe(0);
  });

  it("rejects unknown flags with exit code 2", async () => {
    const { terminal, done } = run(["--yes"]);
    expect(await done).toBe(2);
    expect(terminal.errors.join("\n")).toContain("Usage:");
  });
});

describe("first live test: spending", () => {
  it('"yes" pays for exactly 6 try-ons, polls at most every 2 seconds and writes the report', async () => {
    const { terminal, done } = run(GO, { answers: ["yes"] });
    expect(await done).toBe(0);
    expect(fake.charged).toBe(6);
    expect(fake.createCalls).toBe(6);
    expect(await creditsUsed()).toBe(6);
    const gaps = fake.pollTimes.slice(1).map((t, i) => t - (fake.pollTimes[i] ?? 0));
    expect(Math.min(...gaps)).toBeGreaterThanOrEqual(2_000);

    const folder = path.join(dataDir, "live", "first-test");
    const files = await readdir(folder);
    expect(files).toEqual(expect.arrayContaining(["report.html", "photo-p1.jpg", "photo-p3.jpg", "blocks-p1.jpg", "grid-p3.jpg", "stripes-p3.jpg"]));
    // The saved file and the stored blob are the exact bytes Clothsy served.
    const served = [...fake.results.values()];
    const saved = new Uint8Array(await readFile(path.join(folder, "blocks-p1.jpg")));
    expect(served.some((b) => Buffer.from(b).equals(Buffer.from(saved)))).toBe(true);

    const html = await readFile(path.join(folder, "report.html"), "utf8");
    expect(html).toContain("Every person shown is a fictional AI-generated person");
    expect(html).toContain("AI-generated try-on");
    expect(html).toContain("2026-12-24");
    expect(html).toContain("Which design measures best");
    // The fake results are blank pictures, so no design's marks survive and the fallback order must be named.
    expect(html).toContain(FALLBACK_ORDER);
    expect(terminal.lines).toContain(FALLBACK_ORDER);
    expect(terminal.lines.some((l) => l.startsWith("Report: "))).toBe(true);
  });

  it("a second run pays for nothing and reuses all 6 results", async () => {
    expect(await run(GO, { answers: ["yes"] }).done).toBe(0);
    const before = fake.createCalls;
    const second = run(GO, { answers: ["yes"] });
    expect(await second.done).toBe(0);
    expect(fake.createCalls - before).toBe(0);
    expect(fake.charged).toBe(6);
    expect(second.terminal.lines).toContain("Cost: 0 credits. All 6 try-ons are already paid for, so nothing will be spent.");
    expect(second.terminal.questions).toEqual([]);
    expect(second.terminal.lines.filter((l) => l.includes("Already paid for in an earlier run"))).toHaveLength(6);
    expect(await creditsUsed()).toBe(6);
  });

  it("a crash after 3 try-ons carries on with the other 3", async () => {
    const first = run(GO, { answers: ["yes"] });
    first.terminal.onLine = (line) => {
      if (line.startsWith("Try-on 4 of 6")) throw new Error("process killed");
    };
    expect(await first.done).toBe(1);
    expect(fake.charged).toBe(3);

    const second = run(GO, { answers: ["yes"] });
    expect(await second.done).toBe(0);
    expect(second.terminal.questions).toEqual(["Type yes to spend 3 credits: "]);
    expect(second.terminal.lines.filter((l) => l.includes("Already paid for in an earlier run"))).toHaveLength(3);
    expect(fake.charged).toBe(6);
    expect(await creditsUsed()).toBe(6);
  });

  it("a crash while waiting for a paid try-on collects it later without paying again", async () => {
    // Each try-on sleeps twice before it is done, so sleep 7 is the first wait of try-on 4, after it was paid.
    clock.beforeSleep = (n) => {
      if (n === 7) throw new Error("process killed");
    };
    expect(await run(GO, { answers: ["yes"] }).done).toBe(1);
    expect(fake.charged).toBe(4);
    clock.beforeSleep = null;

    const second = run(GO, { answers: ["yes"] });
    expect(await second.done).toBe(0);
    expect(second.terminal.questions).toEqual(["Type yes to spend 2 credits: "]);
    expect(fake.charged).toBe(6);
  });
});

describe("first live test: the key stays secret", () => {
  async function everything(terminal: ReturnType<typeof fakeTerminal>): Promise<string> {
    const report = await readFile(path.join(dataDir, "live", "first-test", "report.html"), "utf8").catch(() => "");
    return `${terminal.text}\n${report}`;
  }

  it("is never printed when Clothsy errors contain it", async () => {
    fake.failCreates = { status: 500, text: `upstream said ${FAKE_KEY}` };
    const { terminal, done } = run(GO, { answers: ["yes"] });
    expect(await done).toBe(1);
    expect(terminal.text).toContain("Failed:");
    expect(await everything(terminal)).not.toContain(FAKE_KEY);
  });

  it("is never printed when a poll throws an error that contains it", async () => {
    fake.failPolls = `socket to ${FAKE_KEY} closed`;
    const { terminal, done } = run(GO, { answers: ["yes"] });
    expect(await done).toBe(1);
    expect(await everything(terminal)).not.toContain(FAKE_KEY);
  });

  it("is hidden when an unexpected crash carries it", async () => {
    clock.beforeSleep = () => {
      throw new Error(`crashed while holding ${FAKE_KEY}`);
    };
    const { terminal, done } = run(GO, { answers: ["yes"] });
    expect(await done).toBe(1);
    expect(terminal.errors.join("\n")).toContain("crashed while holding [hidden]");
    expect(await everything(terminal)).not.toContain(FAKE_KEY);
  });
});
