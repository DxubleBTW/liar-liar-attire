import { describe, expect, it } from "vitest";
import { createFinisher, GIVE_UP_MS, STEP_MS, type FinisherStorage } from "../../cloudflare/finish-later";

function memory(): FinisherStorage & { alarm: number | null } {
  const values = new Map<string, unknown>();
  return {
    alarm: null,
    async get<T>(key: string) { return structuredClone(values.get(key)) as T | undefined; },
    async put(key, value) { values.set(key, structuredClone(value)); },
    async setAlarm(at) { this.alarm = at; },
  };
}

function setup(step: (id: string) => Promise<boolean>) {
  const storage = memory();
  const clock = { at: 1_000_000 };
  const finisher = createFinisher({ storage, step, now: () => clock.at });
  /** What Cloudflare does: at the alarm's time it clears the alarm and calls the handler. */
  const ring = async (): Promise<void> => {
    clock.at = storage.alarm!;
    storage.alarm = null;
    await finisher.ring();
  };
  return { storage, clock, finisher, ring };
}

describe("finishing a judge check with no page open", () => {
  it("takes a step every few seconds until the check is finished, then rests", async () => {
    const steps: string[] = [];
    const s = setup(async (id) => { steps.push(id); return steps.length >= 3; });
    await s.finisher.add("judge-1");
    expect(s.storage.alarm).toBe(s.clock.at + STEP_MS);
    for (let i = 0; i < 3; i++) await s.ring();
    expect(steps).toEqual(["judge-1", "judge-1", "judge-1"]);
    expect(s.storage.alarm).toBeNull();
  });

  it("keeps going after a step that failed, and one bad check does not hold up another", async () => {
    let calls = 0;
    const good: string[] = [];
    const s = setup(async (id) => {
      if (id === "judge-bad" && ++calls === 1) throw new Error("Network connection lost.");
      good.push(id);
      return true;
    });
    await s.finisher.add("judge-bad");
    await s.finisher.add("judge-good");
    await s.ring();
    expect(good).toEqual(["judge-good"]);
    await s.ring();
    expect(good).toEqual(["judge-good", "judge-bad"]);
    expect(s.storage.alarm).toBeNull();
  });

  it("gives up on a check that never finishes, so it cannot run for days", async () => {
    let steps = 0;
    const s = setup(async () => { steps++; return false; });
    await s.finisher.add("judge-1");
    while (s.storage.alarm !== null) await s.ring();
    expect(s.clock.at - 1_000_000).toBeGreaterThan(GIVE_UP_MS);
    expect(steps).toBeLessThan(GIVE_UP_MS / STEP_MS + 2);
  });

  it("does not lose a check that starts while another one takes its step", async () => {
    const seen: string[] = [];
    const s = setup(async (id) => {
      seen.push(id);
      if (id === "judge-1") await s.finisher.add("judge-2");
      return true;
    });
    await s.finisher.add("judge-1");
    await s.ring();
    expect(s.storage.alarm).not.toBeNull();
    await s.ring();
    expect(seen).toEqual(["judge-1", "judge-2"]);
  });

  it("gives a check that was started again its full time", async () => {
    const s = setup(async () => false);
    await s.finisher.add("judge-1");
    s.clock.at += GIVE_UP_MS - 1;
    await s.finisher.add("judge-1");
    await s.ring();
    expect(s.storage.alarm).not.toBeNull();
  });
});
