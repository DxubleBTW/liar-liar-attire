/** Decides, mark by mark: present, moved, changed, missing, hidden or unreadable. */
import { colorDistance, hueDistance, toOklch, type Oklab, type Rgb } from "../image/color";
import { median, type Raster } from "../image/raster";
import type { MarkReading, MarkState } from "../domain";
import { COLOR_KEYS, COLOR_LAB, type InkColor, type Mark, type ShirtDesign } from "../shirt/design";
import type { Palette } from "./align";
import { classify, divide, frameQuad, gutterPoints, gutterSides, inFrame, isFabric, looksLikeSkin, medianRgb, pixelAt, readInk, type Frame, type Material } from "./light";
import type { Located, SeenCell } from "./locate";
import { THRESHOLDS as T } from "./thresholds";

export interface MarkResult extends MarkReading {
  mark: Mark;
  cell: SeenCell | null;
  /** Where it was found by its color alone, when its outline could not be made out. */
  spot?: { row: number; col: number; white: Rgb };
  /** Printed color with the light removed. Null when we should not judge it. */
  lab: Oklab | null;
}

/** Something that happened to a whole row or column. */
export interface LineEvent { axis: "row" | "column"; what: "closed-up" | "twice" | "moved"; line: number }

export interface MarksReport {
  results: MarkResult[];
  /** Width of a square's blurred edge, as a share of the square, and the typical side of a square in pixels. */
  softness: number;
  side: number;
  events: LineEvent[];
  /** What each ink looks like in this picture, from the squares that carry it. */
  inks: Partial<Record<InkColor, { lab: Oklab; marks: MarkResult[] }>>;
}

interface Place { at: number; seen: boolean }

/** How printed lines map onto lines seen in the picture, along one axis. */
class Lines {
  private readonly pairs: readonly (readonly [seen: number, printed: number])[];
  private readonly home = new Map<number, number>();
  private readonly outOfOrder = new Set<number>();
  readonly events: LineEvent[] = [];

  constructor(map: ReadonlyMap<number, number>, count: number, axis: LineEvent["axis"], private readonly direction: 1 | -1, private readonly offset: number) {
    this.pairs = [...map.entries()].sort((a, b) => a[0] - b[0]);
    for (const [seen, printed] of this.pairs) {
      if (this.home.has(printed)) this.events.push({ axis, what: "twice", line: printed });
      if (!this.home.has(printed) || this.expectedAt(seen) === printed) this.home.set(printed, seen);
      const clashes = this.pairs.some(([s, p]) => s !== seen && Math.sign(s - seen) * direction !== Math.sign(p - printed));
      if (clashes && this.expectedAt(seen) !== printed) this.outOfOrder.add(seen);
    }
    for (let line = 0; line < count; line++) {
      if (this.moved(line)) this.events.push({ axis, what: "moved", line });
      if (this.place(line) === "closed-up") this.events.push({ axis, what: "closed-up", line });
    }
  }

  private expectedAt(seen: number): number {
    return seen * this.direction + this.offset;
  }

  moved(printed: number): boolean {
    const seen = this.home.get(printed);
    return seen !== undefined && this.outOfOrder.has(seen);
  }

  /** Where a printed line is, or would be. "closed-up" when its neighbors left no room for it, "replaced" when another line took its place. */
  place(printed: number): Place | "closed-up" | "replaced" {
    const known = this.home.get(printed);
    if (known !== undefined) return { at: known, seen: true };
    const steady = this.pairs.filter(([seen]) => !this.outOfOrder.has(seen));
    const before = steady.filter(([, p]) => p < printed).sort((a, b) => b[1] - a[1])[0];
    const after = steady.filter(([, p]) => p > printed).sort((a, b) => a[1] - b[1])[0];
    if (before && after && Math.abs(after[0] - before[0]) < after[1] - before[1]) return "closed-up";
    const from = before ?? after;
    if (!from) return { at: (printed - this.offset) * this.direction, seen: false };
    const at = from[0] + (printed - from[1]) * this.direction;
    return this.pairs.some(([seen]) => seen === at) ? "replaced" : { at, seen: false };
  }
}

export function readMarks(image: Raster, design: ShirtDesign, found: Located): MarksReport {
  const { alignment, cells } = found;
  const rows = new Lines(alignment.rows, design.rows, "row", 1, alignment.rowOffset);
  const cols = new Lines(alignment.cols, design.cols, "column", alignment.mirrored ? -1 : 1, alignment.colOffset);
  const byPlace = new Map(cells.map((c) => [`${c.row},${c.col}`, c]));
  const cellOf = (mark: Mark): SeenCell | undefined => {
    const row = rows.place(mark.row);
    const col = cols.place(mark.col);
    return typeof row === "string" || typeof col === "string" ? undefined : byPlace.get(`${row.at},${col.at}`);
  };
  const palette = inksHere(design, cellOf, found.palette);
  const typicalArea = areaRuler(found);
  const softness = edgeSoftness(image, cells);
  // In a soft picture a square can lose its shape without anyone changing it.
  const side = median(cells.map((c) => Math.sqrt(c.blob.area)));
  const shapeIsClear = softness <= T.softForShape && side >= T.minSquareForShape;
  const typicalFill = median(cells.map((c) => c.blob.fill));

  const results = design.marks.map((mark): MarkResult => {
    const row = rows.place(mark.row);
    const col = cols.place(mark.col);
    const result = (state: MarkState, note: string, extra: Partial<MarkResult> = {}): MarkResult => ({
      id: mark.id, number: mark.number, state, note, quad: null, colorError: null, mark, cell: null, lab: null, ...extra,
    });
    if (row === "closed-up" || col === "closed-up") return result("missing", "The squares around it closed up over its place.");
    if (row === "replaced" || col === "replaced") return result("missing", `Another ${row === "replaced" ? "row" : "column"} is printed in its place.`);

    const cell = byPlace.get(`${row.at},${col.at}`);
    if (!cell) return lookFor(image, design, found, mark, row, col, shapeIsClear, result);
    const error = cell.lab ? colorDistance(cell.lab, COLOR_LAB[mark.color]) : null;
    const base = { cell, lab: cell.clipped ? null : cell.lab, quad: cell.blob.quad, colorError: error };

    const area = cell.blob.area / typicalArea(cell);
    if (area < 0.72 && covered(image, cell.frame, found.gutter.x, cell.white)) return result("hidden", "Something covers part of it.", { quad: cell.blob.quad });
    if (alignment.mirrored) return result("moved", "The print is mirrored.", base);
    if (area < 0.5 && !shapeIsClear) return result("unreadable", "The picture is too soft here to tell.", { quad: cell.blob.quad });
    if (area < 0.5) return result("changed", SHAPE_NOTES.partial, { ...base, lab: null });
    if (shapeIsClear && cell.blob.fill > T.meltedFill * Math.max(1, typicalFill)) return result("changed", "It lost its corners and is no longer a square.", base);
    if (cell.lab && !cell.clipped) {
      const own = colorDistance(cell.lab, palette[mark.color]);
      const other = nearestOther(cell.lab, palette, mark.color);
      if (own > T.repainted && (own - other.distance > 6 || own > T.repainted * 2)) {
        return shapeIsClear ? result("changed", REPAINTED, { ...base, lab: null }) : result("unreadable", "The picture is too soft here to be sure of the color.", { quad: cell.blob.quad });
      }
    }
    if (rows.moved(mark.row)) return result("moved", `Its whole row sits where row ${clampLine(row.at + alignment.rowOffset, design.rows)} should be.`, base);
    if (cols.moved(mark.col)) return result("moved", `Its whole column sits where column ${clampLine(col.at + alignment.colOffset, design.cols)} should be.`, base);
    return result("present", "Found where it should be.", base);
  });
  tradePlaces(results, palette);
  if (softness <= T.softForGaps) markBridges(image, design, found.surface, results);
  forgiveCovered(results);

  const inks: MarksReport["inks"] = {};
  for (const ink of COLOR_KEYS) {
    const marks = results.filter((r) => r.mark.color === ink && r.lab && (r.state === "present" || r.state === "moved"));
    if (marks.length >= 2) inks[ink] = { lab: medianLab(marks.map((m) => m.lab!)), marks };
  }
  return {
    results, inks,
    events: [...rows.events, ...cols.events],
    softness,
    side,
  };
}

/** How gradually ink turns into fabric. Separates a soft picture, which hides things, from a changed one. */
function edgeSoftness(image: Raster, cells: readonly SeenCell[]): number {
  const widths = cells.flatMap(({ frame, white }) => [-1, 1].flatMap((side) => {
    const ink = pixelAt(image, ...xy(inFrame(frame, side * 0.72, 0.72)));
    if (!ink) return [];
    const span = Math.hypot(white[0] - ink[0], white[1] - ink[1], white[2] - ink[2]);
    if (span < 0.15) return [];
    let from: number | null = null;
    for (let t = 0.7; t < 1.5; t += 0.02) {
      const c = pixelAt(image, ...xy(inFrame(frame, side * t, 0.72)));
      if (!c) return [];
      const share = Math.hypot(c[0] - ink[0], c[1] - ink[1], c[2] - ink[2]) / span;
      if (from === null && share > 0.2) from = t;
      // Half the side is one unit, so divide by two for a share of the whole square.
      if (share > 0.8) return [(t - (from ?? t)) / 2];
    }
    return [0.4];
  }));
  return widths.length ? median(widths) : 1;
}

const xy = (p: { x: number; y: number }): [number, number] => [p.x, p.y];

const clampLine = (line: number, count: number): number => Math.min(count, Math.max(1, line + 1));
const medianLab = (labs: readonly Oklab[]): Oklab => ({ L: median(labs.map((l) => l.L)), a: median(labs.map((l) => l.a)), b: median(labs.map((l) => l.b)) });

/** When every square of one ink shifted together, that is a color change, not many repainted squares. */
function inksHere(design: ShirtDesign, cellOf: (mark: Mark) => SeenCell | undefined, start: Palette): Palette {
  const palette = { ...start };
  for (const ink of COLOR_KEYS) {
    const labs = design.marks.filter((m) => m.color === ink).flatMap((m) => cellOf(m)?.lab ?? []);
    if (labs.length < 3) continue;
    const middle = medianLab(labs);
    if (labs.filter((l) => colorDistance(l, middle) < 8).length >= labs.length * 0.6) palette[ink] = middle;
  }
  return palette;
}

function nearestOther(lab: Oklab, palette: Palette, own: InkColor): { ink: InkColor; distance: number } {
  return COLOR_KEYS.filter((k) => k !== own).map((ink) => ({ ink, distance: colorDistance(lab, palette[ink]) })).reduce((a, b) => (b.distance < a.distance ? b : a));
}

/** Expected patch size at a place, from the surface, scaled to how big patches really come out in this picture. */
function areaRuler({ cells, surface }: Located): (cell: SeenCell) => number {
  const flat = (c: SeenCell): number => {
    const { perCol, perRow } = surface.slope(c.col, c.row);
    return Math.max(1, Math.abs(perCol.x * perRow.y - perCol.y * perRow.x));
  };
  const scale = median(cells.map((c) => c.blob.area / flat(c)));
  return (cell) => flat(cell) * scale;
}

/** True when the fabric around a mark is not in view either, so something lies on top. */
function covered(image: Raster, frame: Frame, gutter: number, light: Rgb): boolean {
  const fabricAt = (points: readonly { x: number; y: number }[]): Rgb[] => points.map((p) => pixelAt(image, p.x, p.y)).filter((c): c is Rgb => c !== null && isFabric(divide(c, light), 0.1));
  const points = gutterPoints(frame, gutter);
  if (fabricAt(points).length < points.length * 0.8) return true;
  // A pale arm passes for fabric point by point, and lies along one side only.
  return gutterSides(frame, gutter).some((side) => looksLikeSkin(fabricAt(side), light));
}

/** Two squares that each show the other's color traded places. */
function tradePlaces(results: MarkResult[], palette: Palette): void {
  const odd = results.flatMap((r) => (r.state === "changed" && r.cell?.lab && r.note === REPAINTED ? [{ r, looks: nearestOther(r.cell.lab, palette, r.mark.color) }] : []));
  for (const a of odd) {
    const partners = odd.filter((b) => b !== a && b.looks.ink === a.r.mark.color && a.looks.ink === b.r.mark.color);
    const partner = partners.length === 1 ? partners[0] : undefined;
    if (!partner || a.r.state !== "changed" || partner.r.state !== "changed") continue;
    a.r.state = partner.r.state = "moved";
    a.r.note = `Traded places with square ${partner.r.number}.`;
    partner.r.note = `Traded places with square ${a.r.number}.`;
  }
}

const REPAINTED = "A different color is printed here.";
const SHAPE_NOTES = { partial: "Only part of this square is left.", smeared: "Something is printed here, but it is no longer a square.", bridge: "It ran into square " } as const;

/** Beside something that covers the shirt, a damaged outline or an odd color is far more likely to be its edge or shadow. */
function forgiveCovered(results: MarkResult[]): void {
  const hidden = results.filter((r) => r.state === "hidden").map((r) => r.mark);
  for (const r of results) {
    if (r.state !== "changed" || !(r.note === REPAINTED || r.note === SHAPE_NOTES.partial || r.note === SHAPE_NOTES.smeared || r.note.startsWith(SHAPE_NOTES.bridge))) continue;
    if (hidden.some((h) => Math.abs(h.row - r.mark.row) <= 1 && Math.abs(h.col - r.mark.col) <= 1)) Object.assign(r, { state: "hidden", note: "Something covers part of it.", cell: null, lab: null });
  }
}

/** Points along the shared side of two neighbors, as shares of a square, and how far off the fitted surface may be. */
const ALONG = [-0.24, -0.12, 0, 0.12, 0.24];
const SLACK = [-0.05, 0, 0.05];
const MIN_GAP_PIXELS = 3;
/** A square further off the fitted surface than this, as a share of the spacing, was swung sideways. Its gaps are elsewhere, and the print check reports it. */
const SWUNG = 0.2;

/**
 * Ink running across the bare fabric between two neighbors, side by side or one below the other. The place comes from
 * the fitted surface, not from the squares: ink that ran out makes its own square look longer and hides the gap.
 */
function markBridges(image: Raster, design: ShirtDesign, surface: Located["surface"], results: MarkResult[]): void {
  const at = new Map(results.map((r) => [r.id, r]));
  const joined: [MarkResult, MarkResult][] = [];
  /** Two squares that became one long block have no outline of their own, only a place where their color shows. */
  const placeOf = ({ cell, spot }: MarkResult): { row: number; col: number; white: Rgb } | null => (cell ? (cell.lab && !swung(cell) ? cell : null) : spot ?? null);
  const swung = ({ row, col, blob }: SeenCell): boolean => {
    const [home, { perCol, perRow }] = [surface.at(col, row), surface.slope(col, row)];
    return Math.hypot(blob.center.x - home.x, blob.center.y - home.y) > SWUNG * Math.min(Math.hypot(perCol.x, perCol.y), Math.hypot(perRow.x, perRow.y));
  };
  for (const a of results) {
    for (const [down, right] of [[0, 1], [1, 0]] as const) {
      const b = at.get(`R${a.mark.row + 1 + down}C${a.mark.col + 1 + right}`);
      if (a.state !== "present" || b?.state !== "present") continue;
      const [here, next] = [placeOf(a), placeOf(b)];
      if (!here || !next || Math.abs(here.row - next.row) + Math.abs(here.col - next.col) !== 1) continue;
      const col = (here.col + next.col) / 2;
      const row = (here.row + next.row) / 2;
      const middle = surface.at(col, row);
      const { perCol, perRow } = surface.slope(col, row);
      const [across, along] = right ? [perCol, perRow] : [perRow, perCol];
      const gap = right ? 1 - design.marks[0]!.rect.w / design.pitchX : 1 - design.marks[0]!.rect.h / design.pitchY;
      if (gap * Math.hypot(across.x, across.y) < MIN_GAP_PIXELS) continue;
      const { white } = here;
      const bare = (t: number): boolean => SLACK.some((o) => {
        const c = pixelAt(image, middle.x + across.x * o + along.x * t, middle.y + across.y * o + along.y * t);
        return c !== null && isFabric(divide(c, white), 0.14);
      });
      if (ALONG.filter(bare).length <= 1) joined.push([a, b]);
    }
  }
  for (const [a, b] of joined) {
    a.state = b.state = "changed";
    a.note = `${SHAPE_NOTES.bridge}${b.number}.`;
    b.note = `${SHAPE_NOTES.bridge}${a.number}.`;
  }
}

/** Fewest bare points, out of 16 in a quarter of a square, that show a color we can trust. */
const MIN_PATCH = 8;

/** Nothing square-shaped was found where this mark belongs. Look at the place itself before saying why. */
function lookFor(image: Raster, design: ShirtDesign, found: Located, mark: Mark, row: Place, col: Place, shapeIsClear: boolean, result: (state: MarkState, note: string, extra?: Partial<MarkResult>) => MarkResult): MarkResult {
  const { cells, surface, gutter } = found;
  const { perCol, perRow } = surface.slope(col.at, row.at);
  const halfX = mark.rect.w / design.pitchX / 2;
  const halfY = mark.rect.h / design.pitchY / 2;
  const frame: Frame = {
    center: surface.at(col.at, row.at),
    halfAcross: { x: perCol.x * halfX, y: perCol.y * halfX },
    halfDown: { x: perRow.x * halfY, y: perRow.y * halfY },
  };
  const quad = frameQuad(frame);
  const light = lightNear(cells, row.at, col.at, found.light);
  const seen: Record<Material, number> = { fabric: 0, ink: 0, color: 0, skin: 0, other: 0, outside: 0 };
  const STEPS = [-0.75, -0.5, -0.25, 0, 0.25, 0.5, 0.75];
  const spots = STEPS.flatMap((b) => STEPS.map((a) => {
    const p = inFrame(frame, a, b);
    return { a, b, color: pixelAt(image, p.x, p.y) };
  }));
  for (const { color } of spots) seen[classify(color, light)] += 1 / spots.length;
  // An arm can cover one corner only, so we look at the bare part of every quarter by itself.
  const bare = (x: number, y: number): Rgb[] => spots.filter((s) => s.a * x >= 0 && s.b * y >= 0).map((s) => s.color).filter((c): c is Rgb => classify(c, light) === "fabric");
  const pale = [-1, 1].some((x) => [-1, 1].some((y) => {
    const patch = bare(x, y);
    return patch.length >= MIN_PATCH && looksLikeSkin(patch, light);
  }));
  if (seen.outside > 0.2) return result("hidden", "It is outside the picture.");

  // The nearest marks we did see tell us whether this place is really on the shirt front.
  const besideRow = cells.some((c) => c.row === row.at && c.col < col.at) && cells.some((c) => c.row === row.at && c.col > col.at);
  const inColumn = cells.filter((c) => c.col === col.at);
  const besideCol = inColumn.some((c) => c.row < row.at) && inColumn.some((c) => c.row > row.at);
  const reach = Math.min(...cells.map((c) => Math.max(Math.abs(c.row - row.at), Math.abs(c.col - col.at))));
  const surrounded = besideRow || besideCol;

  const underCover = covered(image, frame, gutter.x, light);
  const faint = readInk(image, frame, gutter.x, light);
  if (!underCover && faint.lab && mark.color !== "ink" && sameHue(faint.lab, mark.color) && faint.lab.L > COLOR_LAB[mark.color].L - 0.12 && reach <= 2) {
    return result("present", "Found, but the color is very faint.", { quad, lab: faint.clipped ? null : faint.lab, colorError: colorDistance(faint.lab, COLOR_LAB[mark.color]), spot: { row: row.at, col: col.at, white: light } });
  }
  if (seen.skin > 0.25 || pale) return result("hidden", "Something is in front of it, most likely an arm or hand.", { quad });
  if (inColumn.length < 2 && !besideRow) return result("unreadable", "This side of the shirt turns away from the camera.", { quad });
  if (reach > 2) return result("unreadable", "Too far from the squares we could read to place it.", { quad });
  if (underCover) return result("hidden", "Something covers this part of the shirt.", { quad });
  if (seen.fabric > 0.8) return result("missing", "Its place is in plain view, and only bare fabric is there.", { quad });
  if (shapeIsClear && surrounded && seen.ink + seen.color > 0.3 && seen.fabric + seen.ink + seen.color > 0.85) return result("changed", SHAPE_NOTES.smeared, { quad });
  return result("unreadable", "The picture is not clear enough here to tell.", { quad });
}

const sameHue = (lab: Oklab, ink: InkColor): boolean => toOklch(lab).C > 0.025 && hueDistance(toOklch(lab).h, toOklch(COLOR_LAB[ink]).h) < 40;

/** Light at the closest marks, because shadows make one number for the whole picture wrong. */
export function lightNear(cells: readonly SeenCell[], row: number, col: number, fallback: Rgb): Rgb {
  const near = [...cells].sort((a, b) => Math.hypot(a.row - row, a.col - col) - Math.hypot(b.row - row, b.col - col)).slice(0, 4);
  return near.length ? medianRgb(near.map((c) => c.white)) : fallback;
}
