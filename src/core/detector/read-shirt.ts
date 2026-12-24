/**
 * The fib detector for the numbered test shirt.
 * We know exactly what was printed, so every difference in the picture has a name and a place.
 */
import { SHIRT_CHECKS, type CheckId, type Finding, type Point, type Quad, type Reading } from "../domain";
import { clamp, median, quantile, type Raster } from "../image/raster";
import { BODY, COLOR_LAB, COLOR_KEYS, SHOULDERS, type InkColor, type ShirtDesign } from "../shirt/design";
import { colorDistance, toOklch, type Oklab } from "../image/color";
import { readHem, type HemReading, type HemStart } from "./hem";
import { lightNear, readMarks, type LineEvent, type MarkResult, type MarksReport } from "./marks";
import { locate, type Located } from "./locate";
import { readNumeral, type DigitReading } from "./numerals";
import { judgePlace, type Worn } from "./place";
import { readStripes } from "./read-stripes";
import { THRESHOLDS as T, THRESHOLDS_VERSION } from "./thresholds";

/** `before` is the photo that went in, at the same size. It shows whether old clothes still cover the chest. */
export function readTestShirt(image: Raster, design: ShirtDesign, before: Raster | null = null): Reading {
  if (design.id === "stripes") return readStripes(image, design, before);
  const started = performance.now();
  const found = locate(image, design, T.minMarksFound);
  const report = found ? readMarks(image, design, found) : null;
  const marks = report?.results ?? [];
  const findings = found && report ? judge(image, design, found, report, before) : nothingFound();
  return {
    kind: "test-shirt",
    thresholdsVersion: THRESHOLDS_VERSION,
    imageWidth: image.width,
    imageHeight: image.height,
    findings,
    marks: report
      ? marks.map(({ id, number, state, quad, colorError, note }) => ({ id, number, state, quad, colorError, note }))
      : design.marks.map(({ id, number }) => ({ id, number, state: "unreadable" as const, quad: null, colorError: null, note: "We could not find the test shirt." })),
    measuredInMs: performance.now() - started,
  };
}

const UNITS: Record<string, Finding["unit"]> = { marks: "marks", order: "marks", hem: "rows", width: "percent", print: "ratio", color: "delta-e", numbers: "marks", place: "percent" };

function unchecked(check: CheckId, headline: string, because: string, extra: Partial<Finding> = {}): Finding {
  return { check, outcome: "unchecked", severity: "none", headline, because, measured: null, expected: null, tolerance: null, unit: UNITS[check]!, confidence: 0, marks: [], regions: [], ...extra };
}

function nothingFound(): Finding[] {
  const because = "Too few of the printed squares could be read to be sure the test shirt is in this picture.";
  return SHIRT_CHECKS.map((check) => unchecked(check, HEADLINE_UNCHECKED[check], because));
}

const HEADLINE_UNCHECKED = {
  marks: "We could not check the squares.",
  order: "We could not check the order of the squares.",
  hem: "We could not check the hem.",
  width: "We could not check the width.",
  print: "We could not check the print for warping.",
  color: "We could not check the colors.",
  numbers: "We could not check the small numbers.",
  place: "We could not check where the shirt sits.",
} as const;

function judge(image: Raster, design: ShirtDesign, found: Located, report: MarksReport, before: Raster | null): Finding[] {
  const { results: marks, events } = report;
  const readable = marks.filter((m) => m.state !== "hidden" && m.state !== "unreadable");
  const coverage = readable.length / marks.length;
  const seen = marks.filter((m) => m.cell);
  if (seen.length / marks.length < T.minCoverage) return nothingFound();
  return [
    judgeMarks(marks, coverage),
    judgeOrder(marks, events, found.byShapeOnly, coverage),
    judgeHem(readHem(image, hemStarts(found, marks), design)),
    judgeWidth(design, found, seen, coverage),
    judgePrint(design, found, seen, coverage),
    judgeColor(report, found.byShapeOnly, coverage),
    judgeNumbers(image, design, report),
    { check: "place", unit: UNITS.place!, marks: [], ...judgePlace(image, before, wornAt(design, found)) },
  ];
}

/** Bare fabric on both sides of the grey strip, above the first row of squares. */
function wornAt(design: ShirtDesign, found: Located): Worn {
  const first = Math.min(...found.cells.map((c) => c.row));
  const colOf = (dx: number): number => (BODY.center + dx - design.originX) / design.pitchX - found.alignment.colOffset;
  const at = (dx: number, gy: number): Point => {
    const row = (gy - design.originY) / design.pitchY - found.alignment.rowOffset;
    const { perRow } = found.surface.slope(colOf(dx), first);
    const p = found.surface.at(colOf(dx), first);
    return { x: p.x + perRow.x * (row - first), y: p.y + perRow.y * (row - first) };
  };
  const spots = (rows: readonly number[], cols: readonly number[]): Worn["chest"] => rows.flatMap((gy) => cols.map((dx) => ({ at: at(dx, gy), light: lightNear(found.cells, first, colOf(dx), found.light) })));
  return {
    chest: spots([232, 252, 272, 292], [-295, -255, -215, -175, 175, 215, 255, 295]),
    upper: spots([232, 247, 262], [-295, -215, -130, -45, 45, 130, 215, 295]),
    shoulders: at(0, SHOULDERS),
    length: Math.abs(at(0, BODY.hemY).y - at(0, BODY.shoulderY).y),
  };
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
    because: [missing.length ? `Missing: ${numbers(missing)}.` : "", repainted.length ? `Changed: ${numbers(repainted)}.` : "", missing.length > 1 ? "Their places are in plain view, and only bare fabric is there." : bad[0]!.note].filter(Boolean).join(" ") + unseenNote(marks),
    ...base, confidence: clamp(0.6 + 0.1 * bad.length, 0, 0.97), marks: bad.map((m) => m.id), regions: quads(bad),
  };
}

const LINE_EVENT: Record<LineEvent["what"], (e: LineEvent) => string> = {
  "closed-up": (e) => `${capital(e.axis)} ${e.line + 1} is gone and its neighbors closed the gap.`,
  twice: (e) => `${capital(e.axis)} ${e.line + 1} is printed twice.`,
  moved: (e) => `${capital(e.axis)} ${e.line + 1} moved.`,
};

function judgeOrder(marks: readonly MarkResult[], events: readonly LineEvent[], byShapeOnly: boolean, coverage: number): Finding {
  const moved = marks.filter((m) => m.state === "moved");
  const placed = marks.filter((m) => m.state === "present" || m.state === "moved").length;
  const base = { measured: moved.length, expected: 0, tolerance: 0, unit: "marks" as const };
  if (byShapeOnly) return unchecked("order", HEADLINE_UNCHECKED.order, "The colors changed too much to tell which square is which.", base);
  if (moved.length === 0 && events.length === 0) {
    if (coverage < T.minCoverageToPass) return unchecked("order", HEADLINE_UNCHECKED.order, `Only ${placed} of ${marks.length} squares are readable, too few to be sure of their order.`, base);
    return { check: "order", outcome: "ok", severity: "none", headline: "The squares are in the right order.", because: `${placed} squares match the printed color pattern, row by row.`, ...base, confidence: clamp(0.5 + coverage * 0.49, 0, 0.99), marks: [], regions: [] };
  }
  const mirrored = moved[0]?.note === "The print is mirrored.";
  const story = events.slice(0, 2).map((e) => LINE_EVENT[e.what](e)).join(" ");
  return {
    check: "order", outcome: "changed", severity: moved.length > 2 || events.length > 0 ? "major" : "minor",
    headline: mirrored ? "The print is mirrored." : moved.length ? `${count(moved.length, "square")} moved to another place.` : story,
    because: mirrored ? "The color pattern reads right to left. The real shirt reads left to right." : moved.length ? moved.length === 2 && !story && moved[0]!.note.includes(`square ${moved[1]!.number}`) ? `Squares ${numbers(moved)} traded places.` : `Moved: ${numbers(moved)}. ${story || moved[0]!.note}` : "The color pattern skips or repeats a line that the real shirt has once.",
    ...base, confidence: clamp(0.65 + 0.06 * (moved.length + events.length * 3), 0, 0.97), marks: moved.map((m) => m.id), regions: quads(moved),
  };
}

/** One walk per bare strip between columns, starting level with the lowest square seen beside it. */
function hemStarts({ surface, cells, light }: Located, marks: readonly MarkResult[]): HemStart[] {
  const seen = marks.filter((m) => m.cell && m.state === "present");
  // Count rows from the top one we can see. When a row in between vanished, the shirt itself did not grow.
  if (seen.length === 0) return [];
  const top = seen.reduce((a, b) => (b.cell!.row < a.cell!.row ? b : a));
  const shift = (m: MarkResult): number => m.mark.row - m.cell!.row;
  // An arm can cut the top row in half and throw it a line off. Then we believe what most squares say.
  const offset = marks.some((m) => m.state === "hidden") ? Math.round(median(seen.map(shift))) : shift(top);
  const printedRow = (row: number): number => row + offset;
  const columns = [...new Set(seen.map((m) => m.cell!.col))].sort((a, b) => a - b);
  return columns.slice(0, -1).flatMap((col, i) => {
    if (columns[i + 1] !== col + 1) return [];
    const left = lowest(seen, col);
    const right = lowest(seen, col + 1);
    if (Math.abs(left.cell!.row - right.cell!.row) > 1) return [];
    const upper = left.cell!.row <= right.cell!.row ? left : right;
    const row = upper.cell!.row;
    const p = surface.at(col + 0.5, row);
    return [{ p, perRow: surface.slope(col + 0.5, row).perRow, row: printedRow(row), light: lightNear(cells, row, col + 0.5, light) }];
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
  if (hem.offBy === null || hem.complete < 2 || hem.spread > T.hemSpread) {
    const reasons = hem.rays.map((r) => r.stoppedBy);
    const main = [...new Set(reasons)].sort((a, b) => reasons.filter((r) => r === b).length - reasons.filter((r) => r === a).length)[0];
    return unchecked("hem", HEADLINE_UNCHECKED.hem, hem.spread > T.hemSpread ? "Different parts of the hem gave different answers." : WHY_NO_HEM[main ?? "nothing"], { tolerance: T.hemRows });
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
  const cols = seen.map((m) => m.cell!.col);
  const rows = seen.map((m) => m.cell!.row);
  const [c0, c1, r0, r1] = [Math.min(...cols), Math.max(...cols), Math.min(...rows), Math.max(...rows)];
  if (c1 - c0 < 2 || r1 - r0 < 3) return unchecked("width", HEADLINE_UNCHECKED.width, "We need three neighboring columns and four rows in view to compare width with length.", { tolerance: T.widthPercent });
  // Fabric turns away at the sides and folds in at the waist. Both hide width and neither adds any,
  // so the widest step and the longest rows are the ones that face the camera.
  let widest = 0;
  for (let row = r0; row <= r1; row++) for (let col = c0 + 0.25; col < c1; col += 0.5) widest = Math.max(widest, length(surface.slope(col, row).perCol));
  const tall: number[] = [];
  for (let row = r0; row < r1; row += 0.5) tall.push(length(surface.slope((c0 + c1) / 2, row).perRow));
  const measured = (widest / quantile(tall, 0.85) / (design.pitchX / design.pitchY) / T.widthBias - 1) * 100;
  const size = Math.abs(measured);
  const tolerance = measured < 0 ? T.widthPercent : T.widthPercentStretched;
  const base = { measured, expected: 0, tolerance, unit: "percent" as const };
  const confidence = strength(size, tolerance, coverage);
  if (size <= tolerance) return { check: "width", outcome: "ok", severity: "none", headline: "The squares kept their shape.", because: size <= T.widthPercent ? `Width against length is within ${size.toFixed(0)} percent of the design.` : `The print is ${size.toFixed(0)} percent wider than drawn. A body can stretch a shirt that much, so this is no fib.`, ...base, confidence, marks: [], regions: [] };
  const narrow = measured < 0;
  return {
    check: "width", outcome: "changed", severity: size >= tolerance + T.widthPercentMajor - T.widthPercent ? "major" : "minor",
    headline: `The print is ${size.toFixed(0)} percent too ${narrow ? "narrow" : "wide"} for its length.`,
    because: `Squares came out ${narrow ? "taller than they are wide" : "wider than they are tall"}. One picture cannot tell a ${narrow ? "slimmed" : "widened"} body from a ${narrow ? "stretched" : "shortened"} shirt, only that the proportions changed.`,
    ...base, confidence, marks: [], regions: outline(surface, c0, c1, r0, r1),
  };
}

const distance = (a: { x: number; y: number }, b: { x: number; y: number }): number => Math.hypot(a.x - b.x, a.y - b.y);
const length = (v: { x: number; y: number }): number => Math.hypot(v.x, v.y);
const outline = (s: Located["surface"], c0: number, c1: number, r0: number, r1: number): Quad[] => [[s.at(c0 - 0.5, r0 - 0.5), s.at(c1 + 0.5, r0 - 0.5), s.at(c1 + 0.5, r1 + 0.5), s.at(c0 - 0.5, r1 + 0.5)]];

function judgePrint(design: ShirtDesign, { surface }: Located, seen: readonly MarkResult[], coverage: number): Finding {
  if (seen.length < 12 || coverage < T.minCoverageToPass * 0.8) return unchecked("print", HEADLINE_UNCHECKED.print, "Too few squares are in view to tell warping from a turned body.", { tolerance: T.printStray });
  const strays = seen.map((m) => {
    const { col, row, blob } = m.cell!;
    const pitch = length(surface.slope(col, row).perRow);
    const p = surface.at(col, row);
    return { m, dx: (blob.center.x - p.x) / pitch, stray: distance(p, blob.center) / pitch };
  });
  const stray = quantile(strays.map((s) => s.stray), 0.8);
  const swing = rowSwing(strays, design.cols);
  const bySwing = swing.size / T.printSwing > stray / T.printStray;
  const [measured, tolerance, major] = bySwing ? [swing.size, T.printSwing, T.printSwingMajor] : [stray, T.printStray, T.printStrayMajor];
  const base = { measured, expected: 0, tolerance, unit: "ratio" as const };
  const confidence = strength(measured, tolerance, coverage);
  const percent = (measured * 100).toFixed(0);
  if (measured <= tolerance) return { check: "print", outcome: "ok", severity: "none", headline: "The print lies smoothly.", because: `Squares sit within ${percent} percent of a square's spacing from where a smooth body would put them.`, ...base, confidence, marks: [], regions: [] };
  const worst = bySwing ? swing.marks : strays.filter((s) => s.stray > tolerance).map((s) => s.m);
  return {
    check: "print", outcome: "changed", severity: measured >= major ? "major" : "minor",
    headline: bySwing ? `The print swings sideways around row ${swing.row + 1}.` : "The print is warped.",
    because: bySwing
      ? `That row sits ${percent} percent of a square's spacing out of line with the rows above and below it. Folds alone reach about 10.`
      : `Squares stray up to ${percent} percent of their spacing from any smooth surface a body could make.`,
    ...base, confidence, marks: worst.map((m) => m.id), regions: quads(worst),
  };
}

/** The most any whole row steps sideways against its two neighbors. A body bends a print slowly, never row by row. */
function rowSwing(strays: readonly { m: MarkResult; dx: number }[], cols: number): { size: number; row: number; marks: MarkResult[] } {
  const rows = [...Map.groupBy(strays, (s) => s.m.cell!.row).entries()]
    .filter(([, group]) => group.length >= Math.min(3, cols - 1))
    .map(([line, group]) => ({ line, group, dx: median(group.map((g) => g.dx)) }))
    .sort((a, b) => a.line - b.line);
  let best = { size: 0, row: 0, marks: [] as MarkResult[] };
  for (let i = 1; i + 1 < rows.length; i++) {
    const [above, here, below] = [rows[i - 1]!, rows[i]!, rows[i + 1]!];
    if (below.line - above.line !== 2) continue;
    const size = Math.abs(above.dx - 2 * here.dx + below.dx);
    if (size > best.size) best = { size, row: here.group[0]!.m.mark.row, marks: here.group.map((g) => g.m) };
  }
  return best;
}

/** The number a square shows now, when it is clearly another one than we printed. Null when it is the same or unclear. */
function rewritten(fit: number, digits: readonly DigitReading[] | null): string | null {
  if (!digits || fit < T.numberClear) return null;
  const changed = digits.filter((d) => d.looks !== d.printed && d.lead >= T.digitLead && d.off <= T.digitOff);
  return changed.length === 0 ? null : digits.map((d) => (changed.includes(d) ? d.looks : d.printed)).join("");
}

/** The numerals tell us whether small details survive, which decides how far logos and text can be trusted. */
function judgeNumbers(image: Raster, design: ShirtDesign, { results, softness, side }: MarksReport): Finding {
  // Beside an arm or a strap, its shadow or edge can cross the number.
  const hidden = results.filter((m) => m.state === "hidden");
  const clearOfCover = (m: MarkResult): boolean => hidden.every((h) => Math.max(Math.abs(h.mark.row - m.mark.row), Math.abs(h.mark.col - m.mark.col)) > 1);
  const usable = results.filter((m) => m.cell && clearOfCover(m) && (m.state === "present" || m.state === "moved") && m.note !== "The print is mirrored.");
  if (softness > T.softForNumbers || side < T.minSquareForNumbers) {
    return unchecked("numbers", HEADLINE_UNCHECKED.numbers, side < T.minSquareForNumbers ? `Squares are only ${side.toFixed(0)} pixels wide in this picture, too small to read the numbers in them.` : "The picture is too soft to read the numbers.");
  }
  const read = usable.flatMap((m) => {
    const numeral = readNumeral(image, design, m.mark, m.cell!.blob.quad);
    return numeral ? [{ m, fit: numeral.own, now: m.state === "present" ? rewritten(numeral.own, numeral.digits) : null }] : [];
  });
  if (read.length < Math.max(6, results.length * T.minCoverage)) return unchecked("numbers", HEADLINE_UNCHECKED.numbers, "Too few squares are in full view to judge the numbers.");
  const poor = read.filter((r) => r.fit < T.numberFit);
  const garbled = (poor.length > read.length * T.numbersLost ? poor : poor.filter((r) => {
    const near = read.filter((o) => o !== r && Math.abs(o.m.mark.row - r.m.mark.row) <= 1 && Math.abs(o.m.mark.col - r.m.mark.col) <= 1);
    return near.length >= 3 && median(near.map((o) => o.fit)) - r.fit > T.numberDrop;
  })).map((r) => r.m);
  const tolerance = Math.floor(read.length * T.numberShare);
  const small = side < T.minSquareForDigits;
  const swapped = small ? [] : read.flatMap(({ m, now }) => (now === null ? [] : [{ m, now }]));
  if (swapped.length > 0) {
    const share = swapped.length / read.length;
    const named = swapped.slice(0, 4).map(({ m, now }) => `${m.number} became ${now}`);
    const rest = swapped.length - named.length;
    return {
      check: "numbers", outcome: "changed", severity: swapped.length >= 3 ? "major" : "minor", headline: `${count(swapped.length, "number")} changed.`,
      because: `${named.length > 1 && rest === 0 ? `${named.slice(0, -1).join(", ")} and ${named.at(-1)}` : named.join(", ")}${rest > 0 ? ` and ${rest} more changed` : ""}. The squares are still there, but the engine redrew what is on them. Small text and logos can change the same way.`,
      measured: read.length - swapped.length, expected: read.length, tolerance: 0, unit: "marks", confidence: clamp(0.7 + share, 0, 0.97), marks: swapped.map(({ m }) => m.id), regions: quads(swapped.map(({ m }) => m)),
    };
  }
  const base = { measured: read.length - garbled.length, expected: read.length, tolerance, unit: "marks" as const };
  const share = garbled.length / read.length;
  if (garbled.length <= tolerance) {
    const [good, all] = [read.length - garbled.length, read.length];
    const because = small
      ? `${good} of ${all} numbers in view look roughly like what we printed. The squares are too small here to tell a 9 from a 5.`
      : garbled.length ? `${good} of ${all} numbers in view match the shapes we printed. A fold can swallow one or two.` : `All ${all} numbers in view match the shapes we printed.`;
    return { check: "numbers", outcome: "ok", severity: "none", headline: small ? "The small numbers kept their rough shape." : "The small numbers are still readable.", because, ...base, confidence: clamp(0.5 + read.length / results.length * 0.4, 0, 0.95), marks: [], regions: [] };
  }
  return {
    check: "numbers", outcome: "changed", severity: share > 0.3 ? "major" : "minor",
    headline: garbled.length === read.length ? "None of the small numbers survived." : `${count(garbled.length, "number")} came out garbled.`,
    because: `The picture is sharp enough to read them, but ${numbers(garbled)} no longer match${garbled.length === 1 ? "es" : ""} what we printed. Expect small text and logos to suffer too.`,
    ...base, confidence: clamp(0.55 + share * 0.4, 0, 0.95), marks: garbled.map((m) => m.id), regions: quads(garbled),
  };
}

const COLOR_NAME: Record<InkColor, string> = { ink: "black", violet: "violet", sky: "blue", green: "green", yellow: "yellow", pink: "pink" };

function judgeColor({ inks: seen, softness }: MarksReport, byShapeOnly: boolean, coverage: number): Finding {
  const tolerance = T.colorDistance;
  if (softness > T.softForColor) return unchecked("color", HEADLINE_UNCHECKED.color, "The picture is too soft. White fabric bleeds into every square, which would make any color look faded.", { tolerance });
  const inks = COLOR_KEYS.flatMap((ink) => {
    const group = seen[ink];
    return group ? [{ ink, own: group.marks, lab: group.lab, off: inkDistance(group.lab, ink) }] : [];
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
    because: `${capital(COLOR_NAME[worst.ink])} came out ${describeShift(worst.lab, worst.ink)}. We compared it with the white fabric beside it, so shade and tinted light are already removed.${byShapeOnly ? " No color is recognizable any more." : ""}`,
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
