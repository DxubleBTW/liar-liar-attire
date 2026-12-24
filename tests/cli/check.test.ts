import { describe, expect, it } from "vitest";
import { runCheck } from "@/cli/check";
import { fakeTerminal, tempDir } from "./fakes";

async function check(args: string[]) {
  const terminal = fakeTerminal();
  const { dir, remove } = await tempDir();
  try {
    const code = await runCheck(args, { terminal, env: { DATA_DIR: dir }, cwd: process.cwd() });
    return { code, terminal };
  } finally {
    await remove();
  }
}

describe("check:audit on the sample audits", () => {
  it("exits 0 when nothing got worse: the first audit has nothing to compare with", async () => {
    const { code, terminal } = await check(["--audit", "sample-first", "--fail-on", "worse"]);
    expect(code).toBe(0);
    expect(terminal.lines.at(-1)).toMatch(/^Audit sample-first: \d+ previews, no earlier audit to compare with, \d+ need a check by hand\. Passed \(--fail-on worse\)\.$/);
  });

  it("exits 1 when the update made previews worse, with one line per worse preview", async () => {
    const { code, terminal } = await check(["--audit", "sample-update", "--fail-on", "worse"]);
    expect(code).toBe(1);
    const worse = terminal.lines.filter((l) => l.startsWith("Got worse"));
    expect(worse.length).toBeGreaterThan(0);
    expect(terminal.lines.at(-1)).toContain(`${worse.length} got worse than sample-first`);
    expect(terminal.lines.at(-1)).toContain("Failed (--fail-on worse).");
  });

  it("exits 1 with --fail-on check when a preview needs a hand check", async () => {
    const { code, terminal } = await check(["--audit", "sample-update", "--fail-on", "check"]);
    expect(code).toBe(1);
    expect(terminal.lines.some((l) => l.startsWith("Check by hand:") || l.startsWith("Got worse, check by hand:"))).toBe(true);
  });

  it("exits 2 on wrong input", async () => {
    expect((await check(["--audit", "sample-first", "--fail-on", "sometimes"])).code).toBe(2);
    expect((await check(["--audit", "no-such-audit"])).code).toBe(2);
    expect((await check([])).code).toBe(2);
    expect((await check(["--audit", "sample-first", "--colour"])).code).toBe(2);
    expect((await check(["--audit", "../etc/passwd"])).code).toBe(2);
  });

  it("--json prints one JSON document and nothing else", async () => {
    const { code, terminal } = await check(["--audit", "sample-update", "--fail-on", "worse", "--json"]);
    expect(code).toBe(1);
    expect(terminal.lines).toHaveLength(1);
    expect(terminal.errors).toEqual([]);
    const body: unknown = JSON.parse(terminal.lines[0] ?? "");
    expect(body).toMatchObject({ audit: { id: "sample-update" }, baselineId: "sample-first", failOn: "worse", passed: false });

    const wrong = await check(["--audit", "nope", "--json"]);
    expect(wrong.code).toBe(2);
    expect(JSON.parse(wrong.terminal.lines[0] ?? "")).toEqual({ error: "There is no audit nope." });
  });
});
