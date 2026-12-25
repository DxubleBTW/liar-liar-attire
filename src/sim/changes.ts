import type { InkColor } from "@/core/shirt/design";

export const SIMULATOR_VERSION = "2";

/** Changes an honest try-on must not make. Each one has a known right answer. */
export type Lie =
  | { kind: "short-hem"; rows: number }
  | { kind: "squashed"; factor: number }
  | { kind: "narrow"; factor: number }
  | { kind: "color-shift"; colors: readonly InkColor[] | "all"; hue: number; chroma: number; light: number }
  | { kind: "blank-row"; row: number }
  | { kind: "closed-up-row"; row: number }
  | { kind: "missing-marks"; ids: readonly string[] }
  /** The first square's ink runs across the bare fabric into the second, its neighbor. */
  | { kind: "joined-marks"; a: string; b: string }
  | { kind: "swapped-marks"; a: string; b: string }
  | { kind: "swapped-rows"; a: number; b: number }
  | { kind: "repeated-row"; row: number }
  | { kind: "mirrored" }
  | { kind: "warped-print"; amount: number; waves: number }
  | { kind: "lost-logo" };

/** Things a camera, a body or a pose does. None of these is a fib. */
export interface Harmless {
  /** Fold depth, 0 to 1. */
  folds: number;
  /** How uneven the light is, 0 to 1. */
  gradient: number;
  /** Warm (positive) or cool (negative) light, -1 to 1. */
  warmth: number;
  exposure: number;
  /** Blur radius in pixels. */
  blur: number;
  /** Sensor noise in 8-bit levels. */
  noise: number;
  /** A soft shadow falling across the shirt, 0 to 1. */
  shadow: number;
  /** Share of the picture height cut off at the bottom, 0 to 0.6. */
  cropBottom: number;
  /** Forearm held across the shirt. */
  arm: "none" | "waist" | "chest";
  jpegQuality: number;
}

/** The photo as it is: only a trace of grain on the print. */
export const STEADY: Harmless = {
  folds: 0, gradient: 0, warmth: 0, exposure: 1, blur: 0, noise: 0.8, shadow: 0, cropBottom: 0, arm: "none", jpegQuality: 90,
};
export const CALM: Harmless = {
  folds: 0.25, gradient: 0.12, warmth: 0, exposure: 1, blur: 0.5, noise: 1.5, shadow: 0, cropBottom: 0, arm: "none", jpegQuality: 92,
};
