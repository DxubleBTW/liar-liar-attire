/** The real check that ships with the app: saved Clothsy pictures, read by today's checker. */
import { createHash } from "node:crypto";
import { readFile } from "node:fs/promises";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { matrix, verdictCounts } from "@/core/audit";
import { isDone } from "@/core/domain";
import { THRESHOLDS_VERSION } from "@/core/detector/thresholds";
import { BUILT_IN, REAL_CHECK, SAMPLE_FIRST, SAMPLE_UPDATE } from "@/sample";
import { isBuiltIn, pictureUrl } from "@/sample/urls";
import { createReplayPack } from "@/server/replay-pack";

const done = REAL_CHECK.runs.filter(isDone);

describe("the real check that ships with the app", () => {
  it("holds only finished Clothsy pictures, each with its try-on id, time and speed", () => {
    expect(REAL_CHECK.mode).toBe("replay");
    expect(done).toHaveLength(REAL_CHECK.runs.length);
    expect(done.filter((r) => r.garment.kind === "product")).toHaveLength(6);
    for (const { state } of done) {
      if (state.source.mode !== "replay") throw new Error("A picture in the real check is not a saved Clothsy result.");
      expect(state.source.tryOnId.length).toBeGreaterThan(0);
      expect(state.latencyMs).toBeGreaterThan(1000);
    }
  });

  it("shows the pictures exactly as Clothsy sent them", async () => {
    const pack = createReplayPack(path.join("assets", "replay"));
    for (const { state } of done) {
      const shown = await readFile(path.join("public", pictureUrl(REAL_CHECK.id, state.image)));
      expect(createHash("sha256").update(shown).digest("hex")).toBe(state.image);
      expect(await pack.blobs.get(state.image)).not.toBeNull();
    }
  });

  it("gives every pair a verdict", () => {
    const counts = verdictCounts(matrix(REAL_CHECK));
    expect(counts.waiting).toBe(0);
    expect(counts.safe + counts.warn + counts.check).toBe(6);
  });
});

describe("audits that ship with the app", () => {
  it("are all known by id, so their pictures are found", () => {
    expect(BUILT_IN.map((a) => a.id)).toEqual([SAMPLE_FIRST.id, SAMPLE_UPDATE.id, REAL_CHECK.id]);
    expect(BUILT_IN.every((a) => isBuiltIn(a.id))).toBe(true);
    expect(isBuiltIn("audit-1")).toBe(false);
  });

  // Fails when a limit changed and nobody ran `npm run build:sample`.
  it("were read with today's limits", () => {
    for (const audit of BUILT_IN) for (const run of audit.runs.filter(isDone)) expect(run.state.reading.thresholdsVersion).toBe(THRESHOLDS_VERSION);
  });
});
