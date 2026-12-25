/**
 * What happens in simulated audits. "first" is an engine that mostly behaves. "update" is the same engine after a
 * made-up update that repaired one thing and broke others. We wrote these fibs ourselves to show the product
 * working: they say nothing about Clothsy or any other engine.
 */
import type { GarmentRef } from "@/core/domain";
import { STEADY, type Harmless, type Lie } from "@/sim/changes";

export type SimulatedEngine = "first" | "update";
export const SIMULATED_ENGINES: Record<SimulatedEngine, string> = { first: "Pretend engine 1", update: "Pretend engine 2" };

/** Light, folds and framing come from the photos themselves. The photo of m5 ends above the hem, so nobody can check a length on it. */
export const PHOTO: Harmless = STEADY;
export const seedOf = (personId: string): number => 10 + Number(personId.slice(1));

const hue = (turn: number, chroma: number, light: number): Lie => ({ kind: "color-shift", colors: "all", hue: turn, chroma, light });

const FIBS: Record<SimulatedEngine, Record<string, readonly Lie[]>> = {
  first: {
    "m3~halfmoon-logo-tee": [{ kind: "lost-logo" }],
    "m2~everyday-ochre-tee": [hue(22, 0.84, 0.04)],
    // This garment is already cut 1.3 rows shorter, so the first part of the cut removes nothing.
    "m4~boxy-block-tee": [{ kind: "short-hem", rows: 2.4 }],
  },
  update: {
    "m2~everyday-ochre-tee": [hue(38, 0.8, 0.05)],
    // This garment is already cut 1.3 rows shorter, so the first part of the cut removes nothing.
    "m4~boxy-block-tee": [{ kind: "short-hem", rows: 2.4 }],
    "m1~harbor-stripe-tee": [{ kind: "short-hem", rows: 2.2 }],
    "m3~fern-print-top": [{ kind: "narrow", factor: 0.8 }],
    "m4~orchard-check-top": [{ kind: "warped-print", amount: 0.45, waves: 3 }],
    "m4~blocks": [{ kind: "missing-marks", ids: ["R3C2", "R4C2", "R4C3"] }, { kind: "swapped-marks", a: "R6C1", b: "R6C4" }],
  },
};

export const fibsFor = (engine: SimulatedEngine, personId: string, garment: GarmentRef): readonly Lie[] => FIBS[engine][`${personId}~${garment.id}`] ?? [];
