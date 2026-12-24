/**
 * The fib detector for the numbered test shirt.
 * We know exactly what was printed, so every difference in the picture has a name and a place.
 */
import type { CheckId, Finding, Quad, Reading } from "../domain";
import { clamp, median, quantile, type Raster } from "../image/raster";
import { COLOR_LAB, COLOR_KEYS, type InkColor, type ShirtDesign } from "../shirt/design";
import { colorDistance, toOklch, type Oklab } from "../image/color";
import { readHem, type HemReading, type HemStart } from "./hem";
import { lightNear, readMarks, type MarkResult } from "./marks";
import { locate, type Located } from "./locate";
import { THRESHOLDS as T, THRESHOLDS_VERSION } from "./thresholds";

export function readTestShirt(image: Raster, design: ShirtDesign): Reading {
  const started = performance.now();
  const found = locate(image, design, T.minMarksFound);
  const marks = found ? readMarks(image, design, found) : [];
  const findings = found ? judge(image, design, found, marks) : nothingFound();
  return {
    kind: "test-shirt",
    thresholdsVersion: THRESHOLDS_VERSION,
    imageWidth: image.width,
    imageHeight: image.height,
    findings,
    marks: found
      ? marks.map(({ id, number, state, quad, colorError, note }) => ({ id, number, state, quad, colorError, note }))
      : design.marks.map(({ id, number }) => ({ id, number, state: "unreadable" as const, quad: null, colorError: null, note: "We could not find the test shirt." })),
    measuredInMs: performance.now() - started,
  };
}

const UNITS: Record<string, Finding["unit"]> = { marks: "marks", order: "marks", hem: "rows", width: "percent", print: "ratio", color: "delta-e" };

function unchecked(check: CheckId, headline: string, because: string, extra: Partial<Finding> = {}): Finding {
  return { check, outcome: "unchecked", severity: "none", headline, because, measured: null, expected: null, tolerance: null, unit: UNITS[check]!, confidence: 0, marks: [], regions: [], ...extra };
}

function nothingFound(): Finding[] {
  const because = "Too few of the printed squares could be read to be sure the test shirt is in this picture.";
  return (["marks", "order", "hem", "width", "print", "color"] as const).map((check) => unchecked(check, HEADLINE_UNCHECKED[check], because));
}

const HEADLINE_UNCHECKED = {
  marks: "We could not check the squares.",
  order: "We could not check the order of the squares.",
  hem: "We could not check the hem.",
  width: "We could not check the width.",
  print: "We could not check the print for warping.",
  color: "We could not check the colors.",
} as const;

function judge(image: Raster, design: ShirtDesign, found: Located, marks: readonly MarkResult[]): Finding[] {
  const readable = marks.filter((m) => m.state !== "hidden" && m.state !== "unreadable");
  const coverage = readable.length / marks.length;
  const seen = marks.filter((m) => m.cell);
  if (seen.length / marks.length < T.minCoverage) return nothingFound();
  return [
    judgeMarks(marks, coverage),
    judgeOrder(marks, coverage),
    judgeHem(readHem(image, hemStarts(design, found, marks), design)),
    judgeWidth(design, found, seen, coverage),
    judgePrint(design, found, seen, coverage),
    judgeColor(marks, found, coverage),
  ];
}

/** Grows from 0.5 at the tolerance to 1 at twice the tolerance or at zero, then shrinks with missing evidence. */
const strength = (measured: number, tolerance: number, coverage: number): number =>
  clamp((0.5 + 0.5 * Math.min(1, Math.abs(Math.abs(measured) - tolerance) / tolerance)) * (0.55 + 0.45 * coverage), 0, 0.99);

const count = (n: number, one: string, many = `${one}s`): string => `${n} ${n === 1 ? one : many}`;
const quads = (marks: readonly MarkResult[]): Quad[] => marks.flatMap((m) => (m.quad ? [m.quad] : []));
const numbers = (marks: readonly MarkResult[]): string => {
  const list = marks.map((m) => m.number).sort((a, b) => a - b);
  return list.length > 6 ? `${list.slice(0, 5).join(", ")} and ${list.length - 5} more` : list.length > 1 ? `${list.slice(0, -1).join(", ")} and ${list.at(-1)}` : String(list[0]);
};

function unseenNote(marks: readonly MarkResult[]): string {
  const hidden = marks.filter((m) => m.state === "hidden").length;
  const unreadable = marks.filter((m) => m.state === "unreadable").length;
  if (hidden + unreadable === 0) return "";
  const parts = [hidden ? `${hidden} hidden` : "", unreadable ? `${unreadable} unreadable` : ""].filter(Boolean);
  return ` Not counted: ${parts.join(" and ")}.`;
}

function judgeMarks(marks: readonly MarkResult[], coverage: number): Finding {
  const missing = marks.filter((m) => m.state === "missing");
  const repainted = marks.filter((m) => m.state === "changed");
  const bad = [...missing, ...repainted];
  const present = marks.filter((m) => m.state === "present" || m.state === "moved").length;
  const base = { measured: present, expected: marks.length, tolerance: 0, unit: "marks" as const };
  if (bad.length === 0) {
    if (coverage < T.minCoverageToPass) return unchecked("marks", "Too few squares are in view to clear this one.", `We could read ${present} of ${marks.length}.${unseenNote(marks)}`, base);
    return { check: "marks", outcome: "ok", severity: "none", headline: "Every square in view survived.", because: `We found ${present} of ${marks.length} squares.${unseenNote(marks)}`, ...base, confidence: clamp(0.5 + coverage * 0.49, 0, 0.99), marks: [], regions: [] };
  }
  const headline = missing.length && repainted.length
    ? `${count(missing.length, "square")} vanished and ${repainted.length} changed.`
    : missing.length ? `${count(missing.length, "square")} vanished.` : `${count(repainted.length, "square")} changed into something else.`;
  return {
    check: "marks", outcome: "changed", severity: bad.length >= Math.max(3, marks.length * 0.1) ? "major" : "minor", headline,
    because: [missing.length ? `Missing: ${numbers(missing)}.` : "", repainted.length ? `Changed: ${numbers(repainted)}.` : "", bad[0]!.note].filter(Boolean).join(" ") + unseenNote(marks),
    ...base, confidence: clamp(0.6 + 0.1 * bad.length, 0, 0.97), marks: bad.map((m) => m.id), regions: quads(bad),
  };
}

function judgeOrder(marks: readonly MarkResult[], coverage: number): Finding {
  const moved = marks.filter((m) => m.state === "moved");
  const placed = marks.filter((m) => m.state === "present" || m.state === "moved").length;
  const base = { measured: moved.length, expected: 0, tolerance: 0, unit: "marks" as const };
  if (moved.length === 0) {
    if (coverage < T.minCoverageToPass) return unchecked("order", HEADLINE_UNCHECKED.order, `Only ${placed} of ${marks.length} squares are readable, too few to be sure of their order.`, base);
    return { check: "order", outcome: "ok", severity: "none", headline: "The squares are in the right order.", because: `${placed} squares match the printed color pattern, row by row.`, ...base, confidence: clamp(0.5 + coverage * 0.49, 0, 0.99), marks: [], regions: [] };
  }
  const mirrored = moved[0]!.note === "The print is mirrored.";
  return {
    check: "order", outcome: "changed", severity: moved.length > 2 ? "major" : "minor",
    headline: mirrored ? "The print is mirrored." : `${count(moved.length, "square")} moved to another place.`,
    because: mirrored ? "The color pattern reads right to left. The real shirt reads left to right." : `Moved: ${numbers(moved)}. ${moved[0]!.note}`,
    ...base, confidence: clamp(0.65 + 0.06 * moved.length, 0, 0.97), marks: moved.map((m) => m.id), regions: quads(moved),
  };
}

/** One walk per bare strip between columns, starting level with the lowest square seen beside it. */
function hemStarts(design: ShirtDesign, { surface, cells, light }: Located, marks: readonly MarkResult[]): HemStart[] {
  const seen = marks.filter((m) => m.cell && m.state === "present");
  const columns = [...new Set(seen.map((m) => m.cell!.col))].sort((a, b) => a - b);
  return columns.slice(0, -1).flatMap((col, i) => {
    if (columns[i + 1] !== col + 1) return [];
    const left = lowest(seen, col);
    const right = lowest(seen, col + 1);
    if (Math.abs(left.cell!.row - right.cell!.row) > 1) return [];
    const upper = left.cell!.row <= right.cell!.row ? left : right;
    const row = upper.cell!.row;
    const p = surface.at(col + 0.5, row);
    return [{ p, perRow: surface.slope(col + 0.5, row).perRow, row: upper.mark.row, light: lightNear(cells, row, col + 0.5, light) }];
  });
}

const lowest = (marks: readonly MarkResult[], col: number): MarkResult => marks.filter((m) => m.cell!.col === col).reduce((a, b) => (b.cell!.row > a.cell!.row ? b : a));

const WHY_NO_HEM: Record<HemReading["rays"][number]["stoppedBy"], string> = {
  "picture-edge": "The picture ends before the shirt does.",
  "no-band": "The dark band above the hem is not visible. The shirt may be tucked in or covered.",
  skin: "Something is in front of the hem, most likely an arm or hand.",
  nothing: "We could not see where the shirt ends.",
  "end-of-shirt": "The hem was only clear in one place, which is not enough to trust.",
};

function judgeHem(hem: HemReading): Finding {
  const base = { measured: hem.offBy, expected: 0, tolerance: T.hemRows, unit: "rows" as const };
  if (hem.offBy === null || hem.complete < 2 || hem.spread > T.hemRows) {
    const reasons = hem.rays.map((r) => r.stoppedBy);
    const main = [...new Set(reasons)].sort((a, b) => reasons.filter((r) => r === b).length - reasons.filter((r) => r === a).length)[0];
    return unchecked("hem", HEADLINE_UNCHECKED.hem, hem.spread > T.hemRows ? "Different parts of the hem gave different answers." : WHY_NO_HEM[main ?? "nothing"], { tolerance: T.hemRows });
  }
  const size = Math.abs(hem.offBy);
  const walked = `${hem.complete} of ${hem.rays.length} lines down the shirt reached the hem band and the edge below it.`;
  if (size <= T.hemRows) {
    return { check: "hem", outcome: "ok", severity: "none", headline: "The hem sits where it should.", because: `${walked} The edge is within ${size.toFixed(1)} rows of the design.`, ...base, confidence: strength(size, T.hemRows, hem.complete / hem.rays.length), marks: [], regions: [] };
  }
  const short = hem.offBy < 0;
  return {
    check: "hem", outcome: "changed", severity: size >= T.hemRowsMajor ? "major" : "minor",
    headline: `The preview makes the shirt ${size.toFixed(1)} rows too ${short ? "short" : "long"}.`,
    because: `${walked} Measured from the lowest square, the shirt ends ${size.toFixed(1)} rows ${short ? "above" : "below"} its real hem.`,
    ...base, confidence: strength(size, T.hemRows, hem.complete / hem.rays.length), marks: [], regions: hemRegions(hem),
  };
}

/** The strip between where the shirt ends and where it should. */
function hemRegions(hem: HemReading): Quad[] {
  const rays = hem.rays.filter((r) => r.offBy !== null && r.found);
  const first = rays[0];
  const last = rays.at(-1);
  if (!first || !last || first === last) return [];
  return [[first.found!, last.found!, last.expected, first.expected]];
}

function judgeWidth(design: ShirtDesign, { surface }: Located, seen: readonly MarkResult[], coverage: number): Finding {
  const tolerance = T.widthPercent;
  const cols = seen.map((m) => m.cell!.col);
  const rows = seen.map((m) => m.cell!.row);
  const [c0, c1, r0, r1] = [Math.min(...cols), Math.max(...cols), Math.min(...rows), Math.max(...rows)];
  if (c1 - c0 < 2 || r1 - r0 < 3) return unchecked("width", HEADLINE_UNCHECKED.width, "We need three neighboring columns and four rows in view to compare width with length.", { tolerance });
  const ratios: number[] = [];
  for (let row = r0; row <= r1; row++) {
    // Fabric turns away at the sides, which squeezes columns there. The widest step faces the camera.
    let widest = 0;
    for (let col = c0; col < c1; col++) widest = Math.max(widest, distance(surface.at(col, row), surface.at(col + 1, row)));
    ratios.push(widest / length(surface.slope((c0 + c1) / 2, row).perRow));
  }
  const measured = (median(ratios) / (design.pitchX / design.pitchY) - 1) * 100;
  const size = Math.abs(measured);
  const base = { measured, expected: 0, tolerance, unit: "percent" as const };
  const confidence = strength(size, tolerance, coverage);
  if (size <= tolerance) return { check: "width", outcome: "ok", severity: "none", headline: "The squares kept their shape.", because: `Width against length is within ${size.toFixed(0)} percent of the design.`, ...base, confidence, marks: [], regions: [] };
  const narrow = measured < 0;
  return {
    check: "width", outcome: "changed", severity: size >= T.widthPercentMajor ? "major" : "minor",
    headline: `The print is ${size.toFixed(0)} percent too ${narrow ? "narrow" : "wide"} for its length.`,
    because: `Squares came out ${narrow ? "taller than they are wide" : "wider than they are tall"}. One picture cannot tell a ${narrow ? "slimmed" : "widened"} body from a ${narrow ? "stretched" : "shortened"} shirt, only that the proportions changed.`,
    ...base, confidence, marks: [], regions: outline(surface, c0, c1, r0, r1),
  };
}

const distance = (a: { x: number; y: number }, b: { x: number; y: number }): number => Math.hypot(a.x - b.x, a.y - b.y);
const length = (v: { x: number; y: number }): number => Math.hypot(v.x, v.y);
const outline = (s: Located["surface"], c0: number, c1: number, r0: number, r1: number): Quad[] => [[s.at(c0 - 0.5, r0 - 0.5), s.at(c1 + 0.5, r0 - 0.5), s.at(c1 + 0.5, r1 + 0.5), s.at(c0 - 0.5, r1 + 0.5)]];

function judgePrint(design: ShirtDesign, { surface }: Located, seen: readonly MarkResult[], coverage: number): Finding {
  const tolerance = T.printStray;
  if (seen.length < 12) return unchecked("print", HEADLINE_UNCHECKED.print, "Too few squares are in view to tell warping from a turned body.", { tolerance });
  const strays = seen.map((m) => {
    const { col, row, blob } = m.cell!;
    return { m, stray: distance(surface.at(col, row), blob.center) / length(surface.slope(col, row).perRow) };
  });
  const measured = quantile(strays.map((s) => s.stray), 0.8);
  const base = { measured, expected: 0, tolerance, unit: "ratio" as const };
  const confidence = strength(measured, tolerance, coverage);
  const percent = (measured * 100).toFixed(0);
  if (measured <= tolerance) return { check: "print", outcome: "ok", severity: "none", headline: "The print lies smoothly.", because: `Squares sit within ${percent} percent of a square's spacing from a smooth surface.`, ...base, confidence, marks: [], regions: [] };
  const worst = strays.filter((s) => s.stray > tolerance).map((s) => s.m);
  return {
    check: "print", outcome: "changed", severity: measured >= T.printStrayMajor ? "major" : "minor",
    headline: "The print is warped.",
    because: `Squares stray up to ${percent} percent of their spacing from any smooth surface a body could make.`,
    ...base, confidence, marks: worst.map((m) => m.id), regions: quads(worst),
  };
}

const COLOR_NAME: Record<InkColor, string> = { ink: "black", violet: "violet", sky: "blue", green: "green", yellow: "yellow", pink: "pink" };

function judgeColor(marks: readonly MarkResult[], { hueTurn }: Located, coverage: number): Finding {
  const tolerance = T.colorDistance;
  const usable = marks.filter((m) => m.lab && m.colorError !== null && (m.state === "present" || m.state === "moved"));
  const inks = COLOR_KEYS.flatMap((ink) => {
    const own = usable.filter((m) => m.mark.color === ink);
    if (own.length < 2) return [];
    const lab: Oklab = { L: median(own.map((m) => m.lab!.L)), a: median(own.map((m) => m.lab!.a)), b: median(own.map((m) => m.lab!.b)) };
    return [{ ink, own, lab, off: inkDistance(lab, ink) }];
  });
  if (inks.length < 4) return unchecked("color", HEADLINE_UNCHECKED.color, "Too few colors had clean white fabric beside them. We compare each color with the fabric next to it.", { tolerance });
  const worst = inks.reduce((a, b) => (b.off > a.off ? b : a));
  const off = inks.filter((i) => i.off > tolerance);
  const base = { measured: worst.off, expected: 0, tolerance, unit: "delta-e" as const };
  const confidence = strength(worst.off, tolerance, coverage);
  if (off.length === 0) {
    if (coverage < T.minCoverageToPass) return unchecked("color", HEADLINE_UNCHECKED.color, "Too few squares are in view to clear every color.", base);
    return { check: "color", outcome: "ok", severity: "none", headline: "The colors are true.", because: `After correcting for the light, the largest difference is ${worst.off.toFixed(1)}, in ${COLOR_NAME[worst.ink]}.`, ...base, confidence, marks: [], regions: [] };
  }
  const affected = off.flatMap((i) => i.own);
  const names = off.map((i) => COLOR_NAME[i.ink]);
  return {
    check: "color", outcome: "changed", severity: worst.off >= T.colorDistanceMajor ? "major" : "minor",
    headline: off.length === inks.length ? "Every color shifted." : `${capital(names.length > 1 ? `${names.slice(0, -1).join(", ")} and ${names.at(-1)}` : names[0]!)} shifted.`,
    because: `${capital(COLOR_NAME[worst.ink])} came out ${describeShift(worst.lab, worst.ink)}. We compared it with the white fabric beside it, so shade and tinted light are already removed.${hueTurn ? " All colors turned the same way." : ""}`,
    ...base, confidence, marks: affected.map((m) => m.id), regions: quads(affected),
  };
}

/** Black under strong light reads as dark grey, which is light, not a fib. Only a tint counts there. */
const inkDistance = (lab: Oklab, ink: InkColor): number =>
  ink === "ink" ? colorDistance({ ...lab, L: COLOR_LAB.ink.L + Math.max(0, Math.abs(lab.L - COLOR_LAB.ink.L) - 0.12) }, COLOR_LAB.ink) : colorDistance(lab, COLOR_LAB[ink]);

function describeShift(lab: Oklab, ink: InkColor): string {
  const seen = toOklch(lab);
  const want = toOklch(COLOR_LAB[ink]);
  const chroma = (seen.C - want.C) * 100;
  const light = (seen.L - want.L) * 100;
  const turn = ((seen.h - want.h + 540) % 360) - 180;
  const hue = ink === "ink" ? 0 : 2 * Math.sqrt(seen.C * want.C) * Math.sin((turn * Math.PI) / 360) * 100;
  const parts = [
    { size: Math.abs(chroma), word: chroma < 0 ? "duller" : "stronger" },
    { size: Math.abs(light), word: light < 0 ? "darker" : "lighter" },
    { size: Math.abs(hue), word: "in a different hue" },
  ].sort((a, b) => b.size - a.size);
  return parts.filter((p) => p.size > parts[0]!.size * 0.55).slice(0, 2).map((p) => p.word).join(" and ");
}

const capital = (s: string): string => s.charAt(0).toUpperCase() + s.slice(1);
