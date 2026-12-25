/**
 * Every number that decides an outcome lives here, with its reason.
 * Change a number, change the version: saved audits keep the version they were judged with.
 */
export const THRESHOLDS_VERSION = "2026-12-24.14";

export const THRESHOLDS = {
  /** Fewest marks we must recognize before we claim to have found the shirt at all. */
  minMarksFound: 6,
  /** Share of all marks that must be in view before we judge marks, order, print or width. */
  minCoverage: 0.35,
  /** Share that must be readable before we say marks, order and color are fine. Finding a fib needs less than clearing one. */
  minCoverageToPass: 0.7,
  /** Rows the fabric edge may sit from the design. Honest pictures stayed under 0.2, belly curve and camera height included. */
  hemRows: 0.3,
  /** Walks down the shirt must agree this well, in rows, before we name a length. */
  hemSpread: 0.35,
  hemRowsMajor: 1,
  /**
   * Percent the print's width against its length may differ. Honest pictures of close and loose fits, turned up to
   * 20 degrees, spread over 12 percent either way, so anything tighter would accuse a snug shirt of lying.
   */
  widthPercent: 13,
  /**
   * The other way needs far more. A broad body stretches an honest shirt until its print is up to 29 percent wider
   * than drawn, and calling that a fib would punish bigger customers. So a small widening slips past this check.
   */
  widthPercentStretched: 33,
  widthPercentMajor: 22,
  /** We measure the widest step in each row, which reads about 3 percent high even on an honest picture. */
  widthBias: 1.03,
  /** How far marks may stray from a smooth surface, as a share of the distance between marks. */
  printStray: 0.115,
  printStrayMajor: 0.2,
  /** How far one row may swing sideways against the rows above and below it, same unit. Folds reach about 0.1. */
  printSwing: 0.125,
  printSwingMajor: 0.25,
  /** A square covers no more than its corners allow. A rounded blob covers more. Against the typical square in the picture. */
  meltedFill: 1.2,
  /** OKLab distance x 100 before one square counts as repainted. */
  repainted: 14,
  /** OKLab distance x 100, after correcting for the light beside each mark. */
  colorDistance: 8,
  colorDistanceMajor: 14,
  /** Width of a blurred edge as a share of a square. Past this, neighboring white bleeds into every color. */
  softForColor: 0.078,
  /** Past this softness, a square can look melted, cut or repainted without having changed. */
  softForShape: 0.085,
  minSquareForShape: 20,
  /** The bare gap between two squares is over a quarter of a square, so it stays visible in softer pictures than a corner does. */
  softForGaps: 0.12,
  /** Numerals have strokes 0.08 of a square wide. Edges softer than this hide them. */
  softForNumbers: 0.085,
  minSquareForNumbers: 26,
  /** In smaller squares a 9 and a 5 differ by two or three pixels. We then only say whether numbers kept their rough shape. */
  minSquareForDigits: 44,
  /** How well a numeral must match its printed shape, from -1 to 1. Clear honest ones reach 0.7. */
  numberFit: 0.38,
  /** Folds blur whole areas, so a garbled number must also read this much worse than its neighbors. */
  numberDrop: 0.28,
  /** A fold can swallow a number or two. More than this share, and it is the picture engine losing detail. */
  numberShare: 0.1,
  /** A number must be this clear before we say it is another one. Folded squares read worse. */
  numberClear: 0.4,
  /** How much of a digit must speak for another one, and how much may still disagree with it, in fifteenths of its shape. */
  digitLead: 1,
  digitOff: 3,
  /** When this share of all numbers fails, the neighbors failed too and no longer say anything. */
  numbersLost: 0.3,
} as const;
export type Thresholds = typeof THRESHOLDS;
