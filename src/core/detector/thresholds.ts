/**
 * Every number that decides an outcome lives here, with its reason.
 * Change a number, change the version: saved audits keep the version they were judged with.
 */
export const THRESHOLDS_VERSION = "2026-12-24.1";

export const THRESHOLDS = {
  /** Fewest marks we must recognize before we claim to have found the shirt at all. */
  minMarksFound: 6,
  /** Share of all marks that must be in view before we judge marks, order, print or width. */
  minCoverage: 0.35,
  /** Share that must be readable before we say marks, order and color are fine. Finding a fib needs less than clearing one. */
  minCoverageToPass: 0.7,
  /** Rows the fabric edge may sit from the design. Belly curve and camera height explain about a quarter row. */
  hemRows: 0.45,
  hemRowsMajor: 1,
  /** Percent the squares' width-to-height shape may differ. Turning 20 degrees away already costs 6 percent. */
  widthPercent: 9,
  widthPercentMajor: 16,
  /** How far marks may stray from a smooth surface, as a share of the distance between marks. */
  printStray: 0.085,
  printStrayMajor: 0.16,
  /** OKLab distance x 100, after correcting for the light beside each mark. */
  colorDistance: 6.5,
  colorDistanceMajor: 13,
} as const;
export type Thresholds = typeof THRESHOLDS;
