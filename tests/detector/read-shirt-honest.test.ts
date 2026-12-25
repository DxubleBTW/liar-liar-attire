import { describe, expect, it } from "vitest";
import { type Harmless } from "@/sim/changes";
import { MANNEQUINS } from "../drawn/people";
import { read, changed, states } from "./shirted";

describe("an honest try-on", () => {
  it.each(MANNEQUINS.map((m, i) => [m.label, i] as const))("raises no alarm on %s", (_label, who) => {
    for (const id of ["blocks", "grid"] as const) {
      const reading = read(who, [], {}, id);
      expect(changed(reading)).toEqual([]);
      expect(states(reading, "present").length).toBeGreaterThanOrEqual(reading.marks.length * 0.95);
      // The fine grid's numbers are too small to read at this size, and we must say so instead of passing them.
      const unread = reading.findings.filter((f) => f.outcome !== "ok").map((f) => [f.check, f.outcome]);
      expect(unread).toEqual(id === "grid" ? [["numbers", "unchecked"]] : []);
    }
  });

  it.each<[string, Partial<Harmless>]>([
    ["strong folds", { folds: 0.9 }],
    ["warm light", { warmth: 1 }],
    ["cool light", { warmth: -1 }],
    ["uneven light", { gradient: 0.6 }],
    ["a hard shadow", { shadow: 0.9 }],
    ["an underexposed photo", { exposure: 0.62 }],
    ["soft focus", { blur: 1.8 }],
    ["noise", { noise: 7 }],
  ])("does not mistake %s for a fib", (_name, harmless) => {
    for (const who of [0, 1, 4]) expect(changed(read(who, [], harmless))).toEqual([]);
  });
});
