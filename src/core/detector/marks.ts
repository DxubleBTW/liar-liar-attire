/** Decides, mark by mark: present, moved, changed, missing, hidden or unreadable. */
import { colorDistance, hueDistance, toOklch, type Oklab, type Rgb } from "../image/color";
import { median, type Raster } from "../image/raster";
import type { MarkReading, MarkState } from "../domain";
import { COLOR_LAB, type Mark, type ShirtDesign } from "../shirt/design";
import { classify, frameQuad, inFrame, medianRgb, pixelAt, readInk, type Frame, type Material } from "./light";
import type { Located, SeenCell } from "./locate";
import { THRESHOLDS } from "./thresholds";

export interface MarkResult extends MarkReading {
  mark: Mark;
  cell: SeenCell | null;
  /** Color as printed, light removed. Null when we should not judge it. */
  lab: Oklab | null;
}

/** How printed lines map onto lines seen in the picture, along one axis. */
class Lines {
  private readonly pairs: readonly (readonly [seen: number, printed: number])[];
  private readonly home = new Map<number, number>();
  private readonly outOfOrder = new Set<number>();

  constructor(map: ReadonlyMap<number, number>, private readonly direction: 1 | -1, private readonly offset: number) {
    this.pairs = [...map.entries()].sort((a, b) => a[0] - b[0]);
    for (const [seen, printed] of this.pairs) {
      if (!this.home.has(printed) || this.expectedAt(seen) === printed) this.home.set(printed, seen);
      const clashes = this.pairs.some(([s, p]) => s !== seen && Math.sign(s - seen) * direction !== Math.sign(p - printed));
      if (clashes && this.expectedAt(seen) !== printed) this.outOfOrder.add(seen);
    }
  }

  private expectedAt(seen: number): number {
    return seen * this.direction + this.offset;
  }

  moved(printed: number): boolean {
    const seen = this.home.get(printed);
    return seen !== undefined && this.outOfOrder.has(seen);
  }

  /** Where a printed line is, or would be. "closed-up" when its neighbors left no room for it. */
  place(printed: number): { at: number; seen: boolean } | "closed-up" {
    const known = this.home.get(printed);
    if (known !== undefined) return { at: known, seen: true };
    const steady = this.pairs.filter(([seen]) => !this.outOfOrder.has(seen));
    const before = steady.filter(([, p]) => p < printed).sort((a, b) => b[1] - a[1])[0];
    const after = steady.filter(([, p]) => p > printed).sort((a, b) => a[1] - b[1])[0];
    if (before && after && Math.abs(after[0] - before[0]) < after[1] - before[1]) return "closed-up";
    const from = before ?? after;
    if (!from) return { at: (printed - this.offset) * this.direction, seen: false };
    return { at: from[0] + (printed - from[1]) * this.direction, seen: false };
  }
}

export function readMarks(image: Raster, design: ShirtDesign, found: Located): MarkResult[] {
  const { alignment, cells } = found;
  const rows = new Lines(alignment.rows, 1, alignment.rowOffset);
  const cols = new Lines(alignment.cols, alignment.mirrored ? -1 : 1, alignment.colOffset);
  const byPlace = new Map(cells.map((c) => [`${c.row},${c.col}`, c]));

  const results = design.marks.map((mark): MarkResult => {
    const row = rows.place(mark.row);
    const col = cols.place(mark.col);
    const result = (state: MarkState, note: string, extra: Partial<MarkResult> = {}): MarkResult => ({
      id: mark.id, number: mark.number, state, note, quad: null, colorError: null, mark, cell: null, lab: null, ...extra,
    });
    if (row === "closed-up" || col === "closed-up") return result("missing", "The squares around it closed up over its place.");

    const cell = byPlace.get(`${row.at},${col.at}`);
    if (!cell) return lookFor(image, design, found, mark, row, col, result);
    const base = { cell, lab: cell.clipped ? null : cell.lab, quad: cell.blob.quad };
    const error = cell.lab ? colorDistance(cell.lab, COLOR_LAB[mark.color]) : null;
    if (alignment.mirrored) return result("moved", "The print is mirrored.", { ...base, colorError: error });
    if (repainted(cell, mark, found.hueTurn)) return result("changed", "A different color is printed here.", { ...base, colorError: error, lab: null });
    if (rows.moved(mark.row)) return result("moved", `Its whole row sits where row ${Math.min(design.rows, Math.max(1, row.at + alignment.rowOffset + 1))} should be.`, { ...base, colorError: error });
    if (cols.moved(mark.col)) return result("moved", "Its whole column sits in another place.", { ...base, colorError: error });
    return result("present", "Found where it should be.", { ...base, colorError: error });
  });

  tradePlaces(results);
  return results;
}

/** A different ink, not just a shifted one: clearly nearer to another printed color than to its own. */
function repainted(cell: SeenCell, mark: Mark, turn: number): boolean {
  if (!cell.lab || cell.ink === mark.color) return false;
  const own = colorDistance(turned(cell.lab, -turn), COLOR_LAB[mark.color]);
  if (own < THRESHOLDS.colorDistanceMajor) return false;
  if (cell.ink === null) return own > THRESHOLDS.colorDistanceMajor * 1.6 && !sameHue(cell.lab, mark);
  return own - colorDistance(turned(cell.lab, -turn), COLOR_LAB[cell.ink]) > 6;
}

const sameHue = (lab: Oklab, mark: Mark): boolean => mark.color !== "ink" && toOklch(lab).C > 0.025 && hueDistance(toOklch(lab).h, toOklch(COLOR_LAB[mark.color]).h) < 40;

function turned(lab: Oklab, degrees: number): Oklab {
  if (degrees === 0) return lab;
  const { L, C, h } = toOklch(lab);
  const r = ((h + degrees) * Math.PI) / 180;
  return { L, a: C * Math.cos(r), b: C * Math.sin(r) };
}

/** Two squares that each show the other's color traded places. */
function tradePlaces(results: MarkResult[]): void {
  const odd = results.filter((r) => r.state === "changed" && r.cell?.ink);
  for (const a of odd) {
    const partners = odd.filter((b) => b !== a && b.cell!.ink === a.mark.color && a.cell!.ink === b.mark.color);
    const partner = partners.length === 1 ? partners[0] : undefined;
    if (!partner || a.state !== "changed" || partner.state !== "changed") continue;
    a.state = partner.state = "moved";
    a.note = `Traded places with square ${partner.number}.`;
    partner.note = `Traded places with square ${a.number}.`;
  }
}

interface Place { at: number; seen: boolean }

/** Nothing square-shaped was found where this mark belongs. Look at the place itself before saying why. */
function lookFor(image: Raster, design: ShirtDesign, found: Located, mark: Mark, row: Place, col: Place, result: (state: MarkState, note: string, extra?: Partial<MarkResult>) => MarkResult): MarkResult {
  const { cells, surface, gutter } = found;
  const center = surface.at(col.at, row.at);
  const { perCol, perRow } = surface.slope(col.at, row.at);
  const halfX = mark.rect.w / design.pitchX / 2;
  const halfY = mark.rect.h / design.pitchY / 2;
  const frame: Frame = {
    center,
    halfAcross: { x: perCol.x * halfX, y: perCol.y * halfX },
    halfDown: { x: perRow.x * halfY, y: perRow.y * halfY },
  };
  const quad = frameQuad(frame);
  const light = lightNear(cells, row.at, col.at, found.light);
  const seen: Record<Material, number> = { fabric: 0, ink: 0, color: 0, skin: 0, other: 0, outside: 0 };
  const STEPS = [-0.75, -0.5, -0.25, 0, 0.25, 0.5, 0.75];
  for (const b of STEPS) for (const a of STEPS) seen[classify(at(image, frame, a, b), light)] += 1 / STEPS.length ** 2;

  if (seen.outside > 0.2) return result("hidden", "It is outside the picture.");
  // The nearest marks we did see tell us whether this place is really on the shirt front.
  const besideRow = cells.some((c) => c.row === row.at && c.col < col.at) && cells.some((c) => c.row === row.at && c.col > col.at);
  const inColumn = cells.filter((c) => c.col === col.at);
  const besideCol = inColumn.some((c) => c.row < row.at) && inColumn.some((c) => c.row > row.at);
  const reach = Math.min(...cells.map((c) => Math.max(Math.abs(c.row - row.at), Math.abs(c.col - col.at))));
  const columnKnown = inColumn.length >= 2;
  const surrounded = besideRow || besideCol;

  const faded = readInk(image, frame, gutter.x, light);
  if (faded.lab && mark.color !== "ink" && sameHue(faded.lab, mark) && reach <= 2) {
    return result("present", "Found, but the color is very faint.", { quad, lab: faded.clipped ? null : faded.lab, colorError: colorDistance(faded.lab, COLOR_LAB[mark.color]) });
  }
  if (seen.skin > 0.25) return result("hidden", "Something is in front of it, most likely an arm or hand.", { quad });
  if (!columnKnown && !besideRow) return result("unreadable", "This side of the shirt turns away from the camera.", { quad });
  if (reach > 2) return result("unreadable", "Too far from the squares we could read to place it.", { quad });
  if (seen.fabric > 0.8 && (surrounded || columnKnown)) return result("missing", "Its place is in plain view, and only bare fabric is there.", { quad });
  if (surrounded && seen.ink + seen.color > 0.3 && seen.fabric + seen.ink + seen.color > 0.85) return result("changed", "Something is printed here, but it is no longer a square.", { quad });
  return result("unreadable", "The picture is not clear enough here to tell.", { quad });
}

const at = (image: Raster, frame: Frame, a: number, b: number): Rgb | null => {
  const p = inFrame(frame, a, b);
  return pixelAt(image, p.x, p.y);
};

/** Light at the closest marks, because shadows make one number for the whole picture wrong. */
export function lightNear(cells: readonly SeenCell[], row: number, col: number, fallback: Rgb): Rgb {
  const near = [...cells].sort((a, b) => Math.hypot(a.row - row, a.col - col) - Math.hypot(b.row - row, b.col - col)).slice(0, 4);
  return near.length ? medianRgb(near.map((c) => c.white)) : fallback;
}

export const typical = (values: readonly number[]): number | null => (values.length ? median(values) : null);
