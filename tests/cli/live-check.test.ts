import { readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { liveAuditId, runLiveCheck } from "@/cli/live-check";
import { runSaveReplay } from "@/cli/save-replay";
import { AuditSchema, isDone, type GarmentRef } from "@/core/domain";
import { SAMPLE_FIRST } from "@/sample";
import { garmentInput, titleOf } from "@/server/garments";
import { createPhotoSource } from "@/server/photos";
import { createReplayProvider } from "@/server/providers/replay";
import { createReplayPack, REPLAY_INDEX_FILE, ReplayIndexSchema } from "@/server/replay-pack";
import { createFileStore } from "@/server/store/file-store";
import { fakeClock, fakeClothsy, fakeTerminal, readyEnv, tempDir, toolDeps, type FakeClock, type FakeClothsy } from "./fakes";

const PLAN = ["--products", "harbor-stripe-tee", "--people", "p1", "--repeats", "1", "--purpose", "demo", "--name", "Halfmoon live check"];
const GO = [...PLAN, "--organizers-approved=yes", "--go"];
const AUDIT_ID = liveAuditId({ name: "Halfmoon live check", productIds: ["harbor-stripe-tee"], personIds: ["p1"], repeats: 1 });

let dataDir: string;
let packDir: string;
const cleanUp: (() => Promise<void>)[] = [];
let clock: FakeClock;
let fake: FakeClothsy;

beforeEach(async () => {
  const data = await tempDir();
  const pack = await tempDir();
  dataDir = data.dir;
  packDir = path.join(pack.dir, "replay");
  cleanUp.push(data.remove, pack.remove);
  clock = fakeClock();
  fake = fakeClothsy(clock);
});
afterEach(async () => {
  for (const remove of cleanUp.splice(0)) await remove();
});

function liveCheck(args: string[], options: { answers?: string[]; env?: Record<string, string | undefined> } = {}) {
  const terminal = fakeTerminal({ answers: options.answers ?? [] });
  return { terminal, done: runLiveCheck(args, toolDeps({ terminal, clock, env: options.env ?? readyEnv(dataDir), fake })) };
}

function saveReplay(args: string[]) {
  const terminal = fakeTerminal();
  return { terminal, done: runSaveReplay(args, { terminal, env: readyEnv(dataDir), cwd: process.cwd(), folder: packDir }) };
}

describe("live check", () => {
  it("shows the plan and its cost without --go, and sends nothing", async () => {
    const { terminal, done } = liveCheck([...PLAN, "--organizers-approved=yes"]);
    expect(await done).toBe(0);
    expect(terminal.lines).toContain("Cost: 2 credits for 2 try-ons.");
    expect(terminal.lines).toContain('Credits: 0 of 100 used, 100 left. For "demo": 0 of 30 used.');
    expect(fake.createCalls).toBe(0);
  });

  it("refuses before the question when the plan costs more than is left for its purpose", async () => {
    const args = ["--products", "harbor-stripe-tee,halfmoon-logo-tee,orchard-check-top,fern-print-top,everyday-ochre-tee", "--people", "p1,p3", "--repeats", "2", "--purpose", "products", "--name", "Too big", "--organizers-approved=yes", "--go"];
    const { terminal, done } = liveCheck(args, { answers: ["yes"] });
    expect(await done).toBe(1);
    expect(terminal.text).toContain('This needs 22 credits but only 14 are left for "products".');
    expect(terminal.questions).toEqual([]);
    expect(fake.createCalls).toBe(0);
  });

  it("asks for organizer approval when fictional people are sent", async () => {
    const { terminal, done } = liveCheck([...PLAN, "--go"], { answers: ["yes"] });
    expect(await done).toBe(1);
    expect(terminal.text).toContain("Not confirmed: ask the organizers whether AI-generated people may be sent");
    expect(terminal.questions).toEqual([]);
  });

  it("runs after yes, saves the audit for the web app and prints its address", async () => {
    const { terminal, done } = liveCheck(GO, { answers: ["yes"] });
    expect(await done).toBe(0);
    expect(terminal.questions).toEqual(["Type yes to spend 2 credits: "]);
    expect(fake.charged).toBe(2);
    const audit = AuditSchema.parse(await createFileStore(dataDir).records.read("audits", AUDIT_ID));
    expect(audit.mode).toBe("live");
    expect(audit.runs.every(isDone)).toBe(true);
    expect(terminal.lines.at(-1)).toBe(`Open the audit at http://localhost:3000/audits/${AUDIT_ID} (start the app with npm run dev first).`);
  });

  it("a second run of the same plan sends nothing and asks nothing", async () => {
    expect(await liveCheck(GO, { answers: ["yes"] }).done).toBe(0);
    const calls = fake.createCalls;
    const again = liveCheck(GO, { answers: ["yes"] });
    expect(await again.done).toBe(0);
    expect(again.terminal.text).toContain("Nothing is left to do, so nothing will be sent.");
    expect(again.terminal.questions).toEqual([]);
    expect(fake.createCalls).toBe(calls);
  });

  it("carries on after a crash without paying twice", async () => {
    clock.beforeSleep = () => {
      throw new Error("process killed");
    };
    expect(await liveCheck(GO, { answers: ["yes"] }).done).toBe(1);
    clock.beforeSleep = null;
    const again = liveCheck(GO, { answers: ["yes"] });
    expect(await again.done).toBe(0);
    expect(again.terminal.text).toContain(`Carrying on with audit ${AUDIT_ID}`);
    expect(fake.charged).toBe(2);
  });

  it("rejects wrong input with exit code 2", async () => {
    for (const args of [["--products", "nope", "--people", "p1", "--purpose", "demo", "--name", "x"], [...PLAN.slice(0, 6), "--purpose", "fun", "--name", "x"], ["--bogus"]]) {
      expect(await liveCheck(args).done).toBe(2);
    }
  });
});

describe("replay pack", () => {
  it("round trip: a saved live audit plays back with identical bytes and no key", async () => {
    expect(await liveCheck(GO, { answers: ["yes"] }).done).toBe(0);
    const saved = saveReplay([AUDIT_ID]);
    expect(await saved.done).toBe(0);
    expect(saved.terminal.lines[0]).toBe(`Saved 2 try-ons from audit ${AUDIT_ID} into ${packDir}.`);

    const pack = createReplayPack(packDir, { warn: () => undefined });
    const provider = createReplayProvider(pack);
    const photo = await createPhotoSource({ uploads: null }).photo("p1");
    if (!photo) throw new Error("p1 photo missing");
    const audit = AuditSchema.parse(await createFileStore(dataDir).records.read("audits", AUDIT_ID));
    for (const run of audit.runs.filter(isDone)) {
      const garment: GarmentRef = run.garment;
      const progress = await provider.start({ personId: "p1", garment, repeat: run.repeat, person: photo, garmentImage: await garmentInput(garment), title: titleOf(garment), purpose: "demo" });
      if (progress.status !== "finished" || progress.outcome.status !== "success") throw new Error(`no replay for ${garment.id}`);
      const stored = await createFileStore(dataDir).blobs.get(run.state.image);
      expect(Buffer.from(progress.outcome.bytes).equals(Buffer.from(stored?.bytes ?? []))).toBe(true);
      expect(progress.outcome.source).toEqual({ mode: "replay", tryOnId: run.state.source.mode === "live" ? run.state.source.tryOnId : "", capturedAt: expect.any(String) });
    }
    expect(fake.results.size).toBe(2);
  });

  it("skips a tampered file with a warning and keeps the rest", async () => {
    expect(await liveCheck(GO, { answers: ["yes"] }).done).toBe(0);
    expect(await saveReplay([AUDIT_ID]).done).toBe(0);
    const { entries } = ReplayIndexSchema.parse(JSON.parse(await readFile(path.join(packDir, REPLAY_INDEX_FILE), "utf8")));
    const [bad, good] = entries;
    if (!bad || !good) throw new Error("expected two entries");
    await writeFile(path.join(packDir, bad.file), "not the same bytes");

    const warnings: string[] = [];
    const pack = createReplayPack(packDir, { warn: (m) => warnings.push(m) });
    expect(await pack.find(bad.requestKey)).toBeNull();
    expect(await pack.blobs.get(bad.file.slice(0, 64))).toBeNull();
    expect(warnings).toEqual([`Replay pack: ${bad.file} does not match its own name, so it was changed after it was saved. It is skipped.`]);
    expect(await pack.find(good.requestKey)).toMatchObject({ image: good.file.slice(0, 64) });
  });

  it("a missing folder is an empty pack", async () => {
    const pack = createReplayPack(path.join(packDir, "does-not-exist"));
    expect(await pack.find("a".repeat(64))).toBeNull();
    expect(await pack.blobs.get("a".repeat(64))).toBeNull();
    await expect(pack.blobs.put(new Uint8Array([1]), "image/png")).rejects.toThrow("read-only");
  });

  it("save-replay refuses an audit that is not live", async () => {
    await createFileStore(dataDir).records.write("audits", SAMPLE_FIRST.id, SAMPLE_FIRST);
    const { terminal, done } = saveReplay([SAMPLE_FIRST.id]);
    expect(await done).toBe(1);
    expect(terminal.errors[0]).toBe(`Audit ${SAMPLE_FIRST.id} is simulated, not live. Only real Clothsy results go into the replay pack.`);
  });
});
