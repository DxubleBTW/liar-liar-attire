/**
 * The fib detector for the striped test shirt: 13 wide bars in one column.
 * The square reader needs a grid to lock onto, which stripes do not have. Instead we read vertical lines down the
 * picture, join the bars they cross, and match them to the printed order. Every run of three colors is unique read
 * down or up, so the colors alone say which stripe is which.
 */
import { SHIRT_CHECKS, type CheckId, type Finding, type MarkState, type Quad, type Reading } from "../domain";
import { colorDistance, fromLinear, hexToRgb, linearToOklab, toLinear, toOklch, type Oklab, type Rgb } from "../image/color";
import { clamp, median, type Raster } from "../image/raster";
import { BODY, COLOR_KEYS, COLOR_LAB, FABRIC, SHOULDERS, type InkColor, type Mark, type ShirtDesign } from "../shirt/design";
import { namesFor, type Palette } from "./align";
import { readHem, type HemReading, type HemStart } from "./hem";
import { classify, divide, medianRgb, pixelAt, roughLight, type Material } from "./light";
import { judgePlace, type Worn } from "./place";
import { THRESHOLDS as T, THRESHOLDS_VERSION } from "./thresholds";

/** Every number the stripes reader adds to THRESHOLDS, with its reason. */
const S = {
  /** Vertical lines across the picture. About ten of them cross a torso at our 768-pixel width. */
  lines: 48,
  /** Share of the width left out on each side. No shirt we can read sits at the very edge. */
  margin: 0.04,
  /** Color strength a white can show against the first grey guess. Warm or cool light tints fabric up to about 0.1. */
  warmFabric: 0.2,
  /** Runs shorter than this share of the picture height are soft edges between two materials, not a material. */
  minRun: 0.0025,
  /** Bars are within these multiples of the typical bar. The neutral strip (1.3) passes, an arm (3 and up) does not. */
  barThinnest: 0.45,
  barThickest: 1.9,
  /** A line must cross this many bars before we believe it is on the shirt. */
  minBarsPerLine: 4,
  /** Bars on neighboring lines are one stripe when they sit this close, in stripe spacings. Stripes are one apart. */
  joinReach: 0.4,
  /** How fast the light follows the fabric down a line, per pixel. Slow enough that a stripe never drags it. */
  lightFollow: 0.08,
  /** Under the hem band the rim of fabric is 0.76 spacings long, between stripes 0.38. Tells the band from a stripe. */
  rimAtLeast: 0.55,
  rimAtMost: 1.5,
  /** Matching scores. Two gaps (1.8) must cost more than one wrong color (1), or a swap would read as gaps. */
  match: 1,
  mismatch: 1,
  extraBar: 1.2,
  skipStripe: 0.6,
  /** Cost per spacing that a match sits away from where its neighbor says. Only breaks ties between equal colors. */
  offPlace: 0.3,
  /** The upside-down order must beat the printed one by this much. Three matches is more than chance gives. */
  flipMargin: 3,
  /** Shares of the samples at a stripe's place that decide why it is not there. Same values as the square reader. */
  bareFabric: 0.8,
  cover: 0.25,
  outside: 0.2,
  /**
   * A stripe crossed on fewer than this share of the lines its neighbors are crossed on, with cover over its place,
   * counts as hidden. An arm crosses the stripes at a slant, so a covered stripe often still shows on a line or two.
   */
  mostlyCovered: 0.4,
  /** When the colors changed, a placement must explain them this well, and this much better than the next one. */
  relearnFit: 0.6,
  relearnMargin: 0.18,
  /** Share of the bars a placement must put on a stripe. Collar and neutral strip leave two or three over. */
  relearnPlaced: 0.7,
  /** An extra bar inside the stripes must be seen on this share of the lines its neighbors are seen on. */
  extraWitnesses: 0.5,
  /** Line readings per ink, and inks, before we judge color. Each stripe is read on several lines. */
  minInkReadings: 3,
  minInks: 4,
} as const;

const FABRIC_RGB = hexToRgb(FABRIC);
const FABRIC_LINEAR: Rgb = [toLinear(FABRIC_RGB[0]), toLinear(FABRIC_RGB[1]), toLinear(FABRIC_RGB[2])];
const BAR_MATERIALS: ReadonlySet<Material> = new Set(["ink", "color", "other"]);

// ------------------------------------------------------------------ types
interface Run { what: Material; start: number; end: number }

interface Bar {
  y: number;
  top: number;
  bottom: number;
  /** Printed color with the light removed, from the fabric right above and below. Null when that was not readable. */
  lab: Oklab | null;
  white: Rgb | null;
  clipped: boolean;
  /** Steps down the ladder of bars on this line, counting from its first bar. */
  place: number;
}

interface ScanLine {
  x: number;
  codes: readonly Material[];
  runs: readonly Run[];
  bars: readonly Bar[];
  /** Typical distance between neighboring bars, in pixels. */
  pitch: number;
  /** Added to a bar's place to get its place on the reference line. */
  offset: number;
}

interface Member { line: ScanLine; bar: Bar }

/** One bar joined over all lines that cross it. */
interface Seen { place: number; members: Member[]; lab: Oklab | null; readings: number }

interface Match { seen: number; slot: number }

interface Alignment { score: number; matches: Match[]; flipped: boolean; agree: number; disagree: number }

interface StripeResult {
  id: string;
  number: number;
  state: MarkState;
  note: string;
  quad: Quad | null;
  colorError: number | null;
  mark: Mark;
  seen: Seen | null;
  lab: Oklab | null;
}

interface StripeEvent { what: "closed-up" | "twice" | "extra"; stripe: number }

interface Found {
  lines: ScanLine[];
  alignment: Alignment;
  learned: boolean;
  results: StripeResult[];
  events: StripeEvent[];
  /** Position against place, per line. */
  placed: Placed[];
}

// ------------------------------------------------------------------ entry
export function readStripes(image: Raster, design: ShirtDesign, before: Raster | null = null): Reading {
  const started = performance.now();
  const found = findStripes(image, design);
  const findings = found ? judge(image, design, found, before) : nothingFound();
  return {
    kind: "test-shirt",
    thresholdsVersion: THRESHOLDS_VERSION,
    imageWidth: image.width,
    imageHeight: image.height,
    findings,
    marks: found
      ? found.results.map(({ id, number, state, quad, colorError, note }) => ({ id, number, state, quad, colorError, note }))
      : design.marks.map(({ id, number }) => ({ id, number, state: "unreadable" as const, quad: null, colorError: null, note: "We could not find the test shirt." })),
    measuredInMs: performance.now() - started,
  };
}

function findStripes(image: Raster, design: ShirtDesign): Found | null {
  if (design.marks.length === 0) return null;
  const scanned = scanAll(image);
  if (!scanned) return null;
  const lines = joinLines(scanned.lines, image.width);
  if (!lines) return null;
  const seen = gather(lines);
  const order = design.marks.map((m) => m.color);
  const placed = placeBars(seen, order);
  if (!placed) return null;
  const judged = judgeStripes(image, design, lines, seen, placed.alignment, placed.palette, scanned.thickness);
  return { lines, alignment: placed.alignment, learned: placed.learned, ...judged };
}


// ------------------------------------------------------------------ reading lines
/** A first white for the whole picture. A grey guess would make warm or cool fabric look tinted. */
function firstLight(image: Raster, xs: readonly number[]): Rgb {
  const rough = roughLight(image);
  const whites: Rgb[] = [];
  for (const x of xs) {
    for (let y = 0; y < image.height; y += 2) {
      const c = pixelAt(image, x, y);
      if (!c) continue;
      const { L, C } = toOklch(linearToOklab(...divide(c, rough)));
      if (L > 0.66 && C / L < S.warmFabric) whites.push(c);
    }
  }
  return whites.length ? medianRgb(whites) : rough;
}

/** Materials down one line, with the light following the fabric so shade and shadows cancel out. */
function readLine(image: Raster, x: number, light: Rgb): Material[] {
  let local = light;
  const codes: Material[] = [];
  const k = S.lightFollow;
  for (let y = 0; y < image.height; y++) {
    const color = pixelAt(image, x, y);
    const what = classify(color, local);
    if (what === "fabric" && color) local = [local[0] * (1 - k) + color[0] * k, local[1] * (1 - k) + color[1] * k, local[2] * (1 - k) + color[2] * k];
    codes.push(what);
  }
  return codes;
}

function toRuns(codes: readonly Material[], minRun: number): Run[] {
  const raw: Run[] = [];
  codes.forEach((what, y) => {
    const last = raw.at(-1);
    if (last && last.what === what) last.end = y + 1;
    else raw.push({ what, start: y, end: y + 1 });
  });
  // Soft edges make short in-between runs. Give each half to its neighbors.
  const solid: Run[] = [];
  for (const run of raw) {
    const last = solid.at(-1);
    if (last && last.what === run.what) last.end = run.end;
    else if (run.end - run.start < minRun && run.what !== "outside") continue;
    else if (last) {
      const seam = Math.round((last.end + run.start) / 2);
      last.end = seam;
      solid.push({ ...run, start: seam });
    } else solid.push({ ...run });
  }
  return solid;
}

/** Runs of ink or color with bare fabric right above and below. */
function candidates(runs: readonly Run[]): number[] {
  const out: number[] = [];
  for (let i = 1; i + 1 < runs.length; i++) {
    if (BAR_MATERIALS.has(runs[i]!.what) && runs[i - 1]!.what === "fabric" && runs[i + 1]!.what === "fabric") out.push(i);
  }
  return out;
}

/** The bar's color against the fabric beside it, like light.ts reads a square against its gutter. */
function measureBar(image: Raster, x: number, runs: readonly Run[], i: number): Omit<Bar, "place"> {
  const run = runs[i]!;
  const thick = run.end - run.start;
  const inner: Rgb[] = [];
  for (let y = Math.ceil(run.start + thick * 0.25); y < run.end - thick * 0.25; y++) {
    const c = pixelAt(image, x, y);
    if (c) inner.push(c);
  }
  const whites: Rgb[] = [];
  const above = runs[i - 1]!;
  const below = runs[i + 1]!;
  const addWhite = (y: number): void => {
    const c = pixelAt(image, x, y);
    if (c) whites.push(c);
  };
  for (let y = Math.max(above.start, run.start - thick); y < above.end - 2; y++) addWhite(y);
  for (let y = below.start + 2; y < Math.min(below.end, run.end + thick); y++) addWhite(y);
  const base = { y: (run.start + run.end) / 2, top: run.start, bottom: run.end };
  if (inner.length === 0 || whites.length < 2) return { ...base, lab: null, white: null, clipped: false };
  const white = medianRgb(whites);
  const [r, g, b] = divide(medianRgb(inner), white);
  return {
    ...base,
    lab: linearToOklab(r * FABRIC_LINEAR[0], g * FABRIC_LINEAR[1], b * FABRIC_LINEAR[2]),
    white,
    clipped: white.filter((v) => fromLinear(v) >= 253.5).length >= 2,
  };
}

const spacing = (bars: readonly { y: number }[]): number => median(bars.slice(1).map((b, i) => b.y - bars[i]!.y));

/** The hem band looks like a stripe. It is the one with a long rim of fabric under it and the end of the shirt below. */
function isHemBand(runs: readonly Run[], i: number, pitch: number, barRuns: ReadonlySet<number>): boolean {
  const rim = runs[i + 1];
  const after = runs[i + 2];
  if (!rim || !after || after.what === "fabric" || after.what === "outside" || barRuns.has(i + 2)) return false;
  const length = (rim.end - rim.start) / pitch;
  return length >= S.rimAtLeast && length <= S.rimAtMost;
}

/** Steps down the ladder. A gap of two spacings is one missing bar, so the next bar sits two places on. */
function withPlaces(bars: readonly Omit<Bar, "place">[], pitch: number): Bar[] {
  let place = 0;
  return bars.map((bar, k) => {
    if (k > 0) place += Math.max(1, Math.round((bar.y - bars[k - 1]!.y) / pitch));
    return { ...bar, place };
  });
}

function scanAll(image: Raster): { lines: Omit<ScanLine, "offset">[]; thickness: number } | null {
  const xs = Array.from({ length: S.lines }, (_, i) => Math.floor(image.width * (S.margin + ((1 - 2 * S.margin) * i) / (S.lines - 1))));
  const light = firstLight(image, xs);
  const minRun = Math.max(2, image.height * S.minRun);
  const read = xs.map((x) => {
    const codes = readLine(image, x, light);
    const runs = toRuns(codes, minRun);
    return { x, codes, runs, found: candidates(runs) };
  });
  const sizes = read.flatMap(({ runs, found }) => found.filter((i) => runs[i]!.what !== "other").map((i) => runs[i]!.end - runs[i]!.start));
  if (sizes.length < T.minMarksFound) return null;
  const thickness = median(sizes);
  const lines = read.flatMap(({ x, codes, runs, found }) => {
    const sized = found.filter((i) => {
      const t = (runs[i]!.end - runs[i]!.start) / thickness;
      return t >= S.barThinnest && t <= S.barThickest;
    });
    if (sized.length < S.minBarsPerLine) return [];
    const rough = spacing(sized.map((i) => ({ y: (runs[i]!.start + runs[i]!.end) / 2 })));
    const set = new Set(sized);
    const kept = sized.filter((i) => !isHemBand(runs, i, rough, set));
    if (kept.length < S.minBarsPerLine) return [];
    const measured = kept.map((i) => measureBar(image, x, runs, i));
    const pitch = spacing(measured);
    return [{ x, codes, runs, bars: withPlaces(measured, pitch), pitch }];
  });
  return lines.length ? { lines, thickness } : null;
}


// ------------------------------------------------------------------ joining lines
/** Neighboring lines see the same stripes a few pixels apart. Their ladders differ by a whole number of places. */
function linkOffset(line: Omit<ScanLine, "offset">, to: ScanLine): number | null {
  const reach = S.joinReach * Math.min(line.pitch, to.pitch);
  const votes = new Map<number, number>();
  for (const bar of line.bars) {
    let best: Bar | null = null;
    for (const other of to.bars) if (!best || Math.abs(other.y - bar.y) < Math.abs(best.y - bar.y)) best = other;
    if (!best || Math.abs(best.y - bar.y) >= reach) continue;
    const offset = best.place + to.offset - bar.place;
    votes.set(offset, (votes.get(offset) ?? 0) + 1);
  }
  const total = [...votes.values()].reduce((a, b) => a + b, 0);
  const [offset, count] = [...votes.entries()].sort((a, b) => b[1] - a[1])[0] ?? [0, 0];
  return count >= 2 && count >= total * 0.6 ? offset : null;
}

/** Starts at the line with the most bars and walks outward. Lines that do not link are not on the shirt. */
function joinLines(read: readonly Omit<ScanLine, "offset">[], width: number): ScanLine[] | null {
  const sorted = [...read].sort((a, b) => a.x - b.x);
  const ref = sorted.reduce((best, l) => (l.bars.length > best.bars.length || (l.bars.length === best.bars.length && Math.abs(l.x - width / 2) < Math.abs(best.x - width / 2)) ? l : best), sorted[0]!);
  const start = sorted.indexOf(ref);
  const reference: ScanLine = { ...ref, offset: 0 };
  const kept: ScanLine[] = [reference];
  for (const step of [-1, 1]) {
    let prev = reference;
    for (let i = start + step; i >= 0 && i < sorted.length; i += step) {
      const line = sorted[i]!;
      if (Math.abs(line.pitch / ref.pitch - 1) > 0.35) continue;
      const offset = linkOffset(line, prev);
      if (offset === null) continue;
      prev = { ...line, offset };
      kept.push(prev);
    }
  }
  return kept.length ? kept.sort((a, b) => a.x - b.x) : null;
}

const medianLab = (labs: readonly Oklab[]): Oklab => ({ L: median(labs.map((l) => l.L)), a: median(labs.map((l) => l.a)), b: median(labs.map((l) => l.b)) });

/** One entry per place on the ladder, with every line that crossed it. */
function gather(lines: readonly ScanLine[]): Seen[] {
  const byPlace = new Map<number, Member[]>();
  for (const line of lines) {
    for (const bar of line.bars) {
      const place = bar.place + line.offset;
      const members = byPlace.get(place) ?? [];
      if (members.some((m) => m.line === line)) continue;
      members.push({ line, bar });
      byPlace.set(place, members);
    }
  }
  return [...byPlace.entries()].sort((a, b) => a[0] - b[0]).map(([place, members]) => {
    const labs = members.flatMap((m) => (m.bar.lab && !m.bar.clipped ? [m.bar.lab] : []));
    return { place, members, lab: labs.length ? medianLab(labs) : null, readings: labs.length };
  });
}

// ------------------------------------------------------------------ matching bars to the printed order
/**
 * Best match of seen bars to printed stripes, keeping both in order but free to skip either. A skipped stripe is
 * missing, hidden or closed up. A skipped bar is the neutral strip, the collar or a stripe printed twice.
 * A wrong color costs less than a skip on both sides, so a swap shows up as two wrong colors, never as gaps.
 */
function alignOnce(seen: readonly Seen[], colors: readonly InkColor[], palette: Palette): { score: number; matches: Match[]; own: (i: number, j: number) => number } {
  const n = seen.length;
  const m = colors.length;
  const names = seen.map((s) => (s.lab ? namesFor(s.lab, palette) : null));
  const own = (i: number, j: number): number => {
    const set = names[i];
    return set ? (set.has(colors[j]!) ? S.match : -S.mismatch) : 0;
  };
  const best: number[][] = [];
  const from: (readonly [number, number] | null)[][] = [];
  for (let i = 0; i < n; i++) {
    best.push([]);
    from.push([]);
    for (let j = 0; j < m; j++) {
      let top = -S.extraBar * i - S.skipStripe * j;
      let link: readonly [number, number] | null = null;
      for (let a = 0; a < i; a++) {
        for (let b = 0; b < j; b++) {
          const off = Math.abs(seen[i]!.place - seen[a]!.place - (j - b));
          const total = best[a]![b]! - S.extraBar * (i - a - 1) - S.skipStripe * (j - b - 1) - S.offPlace * Math.min(2, off);
          if (total > top) {
            top = total;
            link = [a, b];
          }
        }
      }
      best[i]!.push(top + own(i, j));
      from[i]!.push(link);
    }
  }
  let score = -S.extraBar * n - S.skipStripe * m;
  let end: readonly [number, number] | null = null;
  for (let i = 0; i < n; i++) {
    for (let j = 0; j < m; j++) {
      const total = best[i]![j]! - S.extraBar * (n - 1 - i) - S.skipStripe * (m - 1 - j);
      if (total > score) {
        score = total;
        end = [i, j];
      }
    }
  }
  const matches: Match[] = [];
  for (let at = end; at; at = from[at[0]]?.[at[1]] ?? null) matches.unshift({ seen: at[0], slot: at[1] });
  return { score, matches, own };
}

/** Tries the printed order down and up. Upside down must win clearly, because chance alone matches a few. */
function alignBoth(seen: readonly Seen[], order: readonly InkColor[], palette: Palette): Alignment {
  const result = (flipped: boolean): Alignment => {
    const colors = flipped ? [...order].reverse() : order;
    const { score, matches, own } = alignOnce(seen, colors, palette);
    const agree = matches.filter((k) => own(k.seen, k.slot) > 0).length;
    const disagree = matches.filter((k) => own(k.seen, k.slot) < 0).length;
    // Store printed rows, whichever way we read.
    const rows = matches.map((k) => ({ seen: k.seen, slot: flipped ? order.length - 1 - k.slot : k.slot }));
    return { score, matches: rows, flipped, agree, disagree };
  };
  const down = result(false);
  const up = result(true);
  return up.score > down.score + S.flipMargin ? up : down;
}

/** Random bars agree with some order about as often as not. Ours must do clearly better, like the square reader asks. */
const convincing = (a: Alignment): boolean => a.agree >= T.minMarksFound && a.agree >= a.disagree * 2.5;

function placeBars(seen: readonly Seen[], order: readonly InkColor[]): { alignment: Alignment; palette: Palette; learned: boolean } | null {
  const plain = alignBoth(seen, order, COLOR_LAB);
  if (convincing(plain) && plain.agree >= plain.matches.length * 0.8) return { alignment: plain, palette: inksHere(seen, order, plain, COLOR_LAB), learned: false };
  const palette = relearn(seen, order);
  const second = palette && alignBoth(seen, order, palette);
  if (palette && second && convincing(second) && second.score > (convincing(plain) ? plain.score : -Infinity) + 2) {
    return { alignment: second, palette: inksHere(seen, order, second, palette), learned: true };
  }
  return convincing(plain) ? { alignment: plain, palette: inksHere(seen, order, plain, COLOR_LAB), learned: false } : null;
}

/** When the stripes of one ink all look alike but not like the print, that is a color change, not repainted stripes. */
function inksHere(seen: readonly Seen[], order: readonly InkColor[], alignment: Alignment, start: Palette): Palette {
  const palette = { ...start };
  for (const ink of COLOR_KEYS) {
    const labs = alignment.matches.flatMap((k) => (order[k.slot] === ink && seen[k.seen]!.lab ? [seen[k.seen]!.lab!] : []));
    if (labs.length < 2) continue;
    const middle = medianLab(labs);
    if (labs.filter((l) => colorDistance(l, middle) < 8).length >= labs.length * 0.6) palette[ink] = middle;
  }
  return palette;
}

const squareDistance = (a: Oklab, b: Oklab): number => (a.L - b.L) ** 2 + (a.a - b.a) ** 2 + (a.b - b.b) ** 2;
const meanLab = (labs: readonly Oklab[]): Oklab => ({
  L: labs.reduce((s, l) => s + l.L, 0) / labs.length,
  a: labs.reduce((s, l) => s + l.a, 0) / labs.length,
  b: labs.reduce((s, l) => s + l.b, 0) / labs.length,
});

/**
 * Finds where the stripes sit without trusting their colors. In the right place, stripes that share an ink share a
 * look, whatever that look has become. Same idea as relearnPalette in align.ts, along one axis and both directions.
 */
function relearn(seen: readonly Seen[], order: readonly InkColor[]): Palette | null {
  const colored = seen.filter((s): s is Seen & { lab: Oklab } => s.lab !== null);
  if (colored.length < order.length * 0.5) return null;
  const center = meanLab(colored.map((s) => s.lab));
  const total = colored.reduce((sum, s) => sum + squareDistance(s.lab, center), 0) / (colored.length - 1);
  if (total < 0.0012) return null;
  const places = colored.map((s) => s.place);
  const [lo, hi] = [Math.min(...places), Math.max(...places)];
  const m = order.length;
  const tries: { score: number; groups: Map<InkColor, Oklab[]> }[] = [];
  for (const flipped of [false, true]) {
    for (let shift = -hi; shift <= m - 1 - lo; shift++) {
      const groups = new Map<InkColor, Oklab[]>();
      let placed = 0;
      for (const s of colored) {
        const slot = s.place + shift;
        if (slot < 0 || slot >= m) continue;
        const ink = order[flipped ? m - 1 - slot : slot]!;
        placed++;
        groups.set(ink, [...(groups.get(ink) ?? []), s.lab]);
      }
      if (placed < colored.length * S.relearnPlaced) continue;
      let within = 0;
      for (const group of groups.values()) {
        const mean = meanLab(group);
        within += group.reduce((sum, lab) => sum + squareDistance(lab, mean), 0);
      }
      tries.push({ score: 1 - within / Math.max(1, placed - groups.size) / total, groups });
    }
  }
  tries.sort((a, b) => b.score - a.score);
  const [best, next] = tries;
  if (!best || best.score < S.relearnFit || best.score - (next?.score ?? 0) < S.relearnMargin) return null;
  return Object.fromEntries(COLOR_KEYS.map((ink) => {
    const group = best.groups.get(ink);
    return [ink, group ? medianLab(group) : COLOR_LAB[ink]];
  })) as Palette;
}


// ------------------------------------------------------------------ positions on each line
type Curve = (place: number) => number;

/** Smooth position against place on one line: a quadratic, because a body bends the print slowly. */
function fitCurve(points: readonly (readonly [number, number])[], pitch: number): { at: Curve; slope: Curve } {
  const distinct = new Set(points.map(([p]) => p)).size;
  if (distinct === 0) return { at: () => Number.NaN, slope: () => pitch };
  if (distinct === 1) {
    const [p0, y0] = points[0]!;
    return { at: (p) => y0 + (p - p0) * pitch, slope: () => pitch };
  }
  const degree = distinct >= 3 ? 2 : 1;
  const k = degree + 1;
  // Normal equations, centered on the mean place to keep them well conditioned.
  const mid = points.reduce((s, [p]) => s + p, 0) / points.length;
  const a: number[][] = Array.from({ length: k }, () => Array<number>(k + 1).fill(0));
  for (const [p, y] of points) {
    const powers = Array.from({ length: k }, (_, i) => (p - mid) ** i);
    for (let r = 0; r < k; r++) {
      for (let c = 0; c < k; c++) a[r]![c]! += powers[r]! * powers[c]!;
      a[r]![k]! += powers[r]! * y;
    }
  }
  const coef = solve(a);
  if (!coef) return { at: (p) => points[0]![1] + (p - points[0]![0]) * pitch, slope: () => pitch };
  return {
    at: (p) => coef.reduce((s, c, i) => s + c * (p - mid) ** i, 0),
    slope: (p) => coef.slice(1).reduce((s, c, i) => s + (i + 1) * c * (p - mid) ** i, 0),
  };
}

/** Gauss-Jordan on a small augmented matrix. Null when the points cannot fix the curve. */
function solve(a: number[][]): number[] | null {
  const k = a.length;
  for (let col = 0; col < k; col++) {
    let pivot = col;
    for (let r = col + 1; r < k; r++) if (Math.abs(a[r]![col]!) > Math.abs(a[pivot]![col]!)) pivot = r;
    if (Math.abs(a[pivot]![col]!) < 1e-9) return null;
    [a[col], a[pivot]] = [a[pivot]!, a[col]!];
    for (let r = 0; r < k; r++) {
      if (r === col) continue;
      const f = a[r]![col]! / a[col]![col]!;
      for (let c = col; c <= k; c++) a[r]![c]! -= f * a[col]![c]!;
    }
  }
  return a.map((row, i) => row[k]! / row[i]!);
}

interface Placed { line: ScanLine; curve: { at: Curve; slope: Curve } }

/** Curves from the matched bars only. Extra bars such as the neutral strip sit off the stripe spacing. */
function curvesFor(lines: readonly ScanLine[], seen: readonly Seen[], matched: ReadonlySet<number>): Placed[] {
  return lines.map((line) => {
    const points = seen.flatMap((s, i) => {
      const member = matched.has(i) ? s.members.find((m) => m.line === line) : undefined;
      return member ? [[s.place, member.bar.y] as const] : [];
    });
    return { line, curve: fitCurve(points, line.pitch) };
  });
}

/** What the picture shows across a band at one place, over every line. */
function lookAt(image: Raster, placed: readonly Placed[], place: number, thickness: number): Record<Material | "cover", number> {
  const seen: Record<Material | "cover", number> = { fabric: 0, ink: 0, color: 0, skin: 0, other: 0, outside: 0, cover: 0 };
  let total = 0;
  for (const { line, curve } of placed) {
    const y = curve.at(place);
    if (!Number.isFinite(y)) continue;
    for (let dy = -0.35; dy <= 0.351; dy += 0.175) {
      const at = Math.round(y + dy * thickness);
      total++;
      if (at < 0 || at >= image.height) {
        seen.outside++;
        continue;
      }
      const what = line.codes[at]!;
      seen[what]++;
      // A run of ink or color far thicker than any stripe is something lying on the shirt.
      const run = line.runs.find((r) => r.start <= at && at < r.end);
      if (what === "skin" || (run && what !== "fabric" && run.end - run.start > thickness * S.barThickest)) seen.cover++;
    }
  }
  for (const key of Object.keys(seen) as (Material | "cover")[]) seen[key] = total ? seen[key] / total : 0;
  return seen;
}

function seenQuad(s: Seen): Quad {
  const sorted = [...s.members].sort((a, b) => a.line.x - b.line.x);
  const [l, r] = [sorted[0]!, sorted.at(-1)!];
  return [{ x: l.line.x, y: l.bar.top }, { x: r.line.x, y: r.bar.top }, { x: r.line.x, y: r.bar.bottom }, { x: l.line.x, y: l.bar.bottom }];
}

function placeQuad(placed: readonly Placed[], place: number, thickness: number): Quad | null {
  const usable = placed.filter((p) => Number.isFinite(p.curve.at(place)));
  const l = usable[0];
  const r = usable.at(-1);
  if (!l || !r) return null;
  const [yl, yr, h] = [l.curve.at(place), r.curve.at(place), thickness / 2];
  return [{ x: l.line.x, y: yl - h }, { x: r.line.x, y: yr - h }, { x: r.line.x, y: yr + h }, { x: l.line.x, y: yl + h }];
}


// ------------------------------------------------------------------ stripe by stripe
function nearestOther(lab: Oklab, palette: Palette, own: InkColor): { ink: InkColor; distance: number } {
  return COLOR_KEYS.filter((k) => k !== own).map((ink) => ({ ink, distance: colorDistance(lab, palette[ink]) })).reduce((a, b) => (b.distance < a.distance ? b : a));
}

/** Where an unmatched stripe should be, from its nearest matched neighbors. "closed-up" when they left no room. */
function expectedPlace(row: number, rows: ReadonlyMap<number, number>, direction: 1 | -1): number | "closed-up" | null {
  const known = [...rows.entries()];
  const above = known.filter(([r]) => r < row).sort((a, b) => b[0] - a[0])[0];
  const below = known.filter(([r]) => r > row).sort((a, b) => a[0] - b[0])[0];
  if (above && below && Math.abs(below[1] - above[1]) < below[0] - above[0]) return "closed-up";
  const from = above ?? below;
  return from ? from[1] + (row - from[0]) * direction : null;
}

function judgeStripes(image: Raster, design: ShirtDesign, lines: readonly ScanLine[], seen: readonly Seen[], alignment: Alignment, palette: Palette, thickness: number): { results: StripeResult[]; events: StripeEvent[]; placed: Placed[] } {
  const bySlot = new Map(alignment.matches.map((k) => [k.slot, k.seen]));
  const placeOf = new Map(alignment.matches.map((k) => [k.slot, seen[k.seen]!.place]));
  const placed = curvesFor(lines, seen, new Set(bySlot.values()));
  const direction = alignment.flipped ? -1 : 1;
  const extras = seen.map((s, i) => ({ s, i })).filter(({ i }) => ![...bySlot.values()].includes(i));
  const typicalLines = median([...bySlot.values()].map((i) => seen[i]!.members.length));

  const results = design.marks.map((mark): StripeResult => {
    const result = (state: MarkState, note: string, extra: Partial<StripeResult> = {}): StripeResult => ({
      id: mark.id, number: mark.number, state, note, quad: null, colorError: null, mark, seen: null, lab: null, ...extra,
    });
    const index = bySlot.get(mark.row);
    if (index !== undefined) {
      const s = seen[index]!;
      if (s.members.length < typicalLines * S.mostlyCovered && lookAt(image, placed, s.place, thickness).cover > S.cover) {
        return result("hidden", "Something covers most of it.", { quad: seenQuad(s) });
      }
      return judgeSeen(s, mark, palette, alignment.flipped, result);
    }
    const place = expectedPlace(mark.row, placeOf, direction);
    if (place === "closed-up") return result("missing", "The stripes around it closed up over its place.");
    if (place === null) return result("unreadable", "Too few stripes were readable to place it.");
    const quad = placeQuad(placed, place, thickness);
    if (extras.some(({ s }) => s.place === place)) return result("missing", "Another stripe is printed in its place.", { quad });
    const look = lookAt(image, placed, place, thickness);
    if (look.outside > S.outside) return result("hidden", "It is outside the picture.", { quad });
    if (look.skin > S.cover) return result("hidden", "Something is in front of it, most likely an arm or hand.", { quad });
    if (look.cover > S.cover) return result("hidden", "Something covers this part of the shirt.", { quad });
    if (look.fabric > S.bareFabric) return result("missing", "Its place is in plain view, and only bare fabric is there.", { quad });
    return result("unreadable", "The picture is not clear enough here to tell.", { quad });
  });
  tradePlaces(results, palette);
  return { results, events: lineEvents(design, seen, alignment, results, extras, palette), placed };
}

function judgeSeen(s: Seen, mark: Mark, palette: Palette, flipped: boolean, result: (state: MarkState, note: string, extra?: Partial<StripeResult>) => StripeResult): StripeResult {
  const base = { seen: s, lab: s.lab, quad: seenQuad(s), colorError: s.lab ? colorDistance(s.lab, COLOR_LAB[mark.color]) : null };
  if (flipped) return result("moved", "The print is upside down.", base);
  if (s.lab) {
    const own = colorDistance(s.lab, palette[mark.color]);
    const other = nearestOther(s.lab, palette, mark.color);
    if (own > T.repainted && (own - other.distance > 6 || own > T.repainted * 2)) return result("changed", "A different color is printed here.", { ...base, lab: null });
  }
  return result("present", s.lab ? "Found where it should be." : "Found, but its color could not be read.", base);
}

/** Two stripes that each show the other's color traded places. */
function tradePlaces(results: StripeResult[], palette: Palette): void {
  const odd = results.flatMap((r) => (r.state === "changed" && r.seen?.lab ? [{ r, looks: nearestOther(r.seen.lab, palette, r.mark.color) }] : []));
  for (const a of odd) {
    const partners = odd.filter((b) => b !== a && b.looks.ink === a.r.mark.color && a.looks.ink === b.r.mark.color);
    const partner = partners.length === 1 ? partners[0] : undefined;
    if (!partner || a.r.state !== "changed" || partner.r.state !== "changed") continue;
    a.r.state = partner.r.state = "moved";
    a.r.lab = a.r.seen!.lab;
    partner.r.lab = partner.r.seen!.lab;
    a.r.note = `Traded places with stripe ${partner.r.number}.`;
    partner.r.note = `Traded places with stripe ${a.r.number}.`;
  }
}

/**
 * Stripes closed up, printed twice, or a bar that belongs nowhere. Only bars between two matched stripes count:
 * above the first stripe sit the collar and the neutral strip, below the last the hem.
 */
function lineEvents(design: ShirtDesign, seen: readonly Seen[], alignment: Alignment, results: readonly StripeResult[], extras: readonly { s: Seen; i: number }[], palette: Palette): StripeEvent[] {
  const events: StripeEvent[] = results.filter((r) => r.note.startsWith("The stripes around it closed up")).map((r) => ({ what: "closed-up", stripe: r.mark.row }));
  const matched = alignment.matches.map((k) => ({ row: k.slot, s: seen[k.seen]! }));
  for (const { s } of extras) {
    const before = matched.filter((m) => m.s.place < s.place).sort((a, b) => b.s.place - a.s.place)[0];
    const after = matched.filter((m) => m.s.place > s.place).sort((a, b) => a.s.place - b.s.place)[0];
    if (!before || !after) continue;
    if (s.members.length < S.extraWitnesses * Math.min(before.s.members.length, after.s.members.length)) continue;
    const names = s.lab ? namesFor(s.lab, palette) : null;
    const twin = [before, after].find((m) => Math.abs(m.s.place - s.place) === 1 && names?.has(design.marks[m.row]!.color));
    events.push(twin ? { what: "twice", stripe: twin.row } : { what: "extra", stripe: before.row });
  }
  return events;
}


// ------------------------------------------------------------------ findings
const UNITS: Record<string, Finding["unit"]> = { marks: "marks", order: "marks", hem: "rows", width: "percent", print: "ratio", color: "delta-e", numbers: "marks", place: "percent" };

function unchecked(check: CheckId, headline: string, because: string, extra: Partial<Finding> = {}): Finding {
  return { check, outcome: "unchecked", severity: "none", headline, because, measured: null, expected: null, tolerance: null, unit: UNITS[check]!, confidence: 0, marks: [], regions: [], ...extra };
}

const HEADLINE_UNCHECKED = {
  marks: "We could not check the stripes.",
  order: "We could not check the order of the stripes.",
  hem: "We could not check the hem.",
  width: "We could not check the width.",
  print: "We could not check the print for warping.",
  color: "We could not check the colors.",
  numbers: "We could not check the small numbers.",
  place: "We could not check where the shirt sits.",
} as const;

/** Checks the stripes cannot answer at all, whatever the picture. */
const NOT_MEASURABLE = {
  width: "Stripes run across the whole shirt and have no side edges, so there is nothing to compare width with length.",
  print: "Stripes have no side edges to show sideways warping, and we do not judge what we cannot measure.",
  numbers: "The striped shirt carries no small numbers to read.",
} as const;

function nothingFound(): Finding[] {
  const because = "Too few of the printed stripes could be read to be sure the test shirt is in this picture.";
  return SHIRT_CHECKS.map((check) => unchecked(check, HEADLINE_UNCHECKED[check], check in NOT_MEASURABLE ? NOT_MEASURABLE[check as keyof typeof NOT_MEASURABLE] : because));
}

function judge(image: Raster, design: ShirtDesign, found: Found, before: Raster | null): Finding[] {
  const { results } = found;
  const readable = results.filter((m) => m.state !== "hidden" && m.state !== "unreadable");
  const coverage = readable.length / results.length;
  if (results.filter((m) => m.seen).length / results.length < T.minCoverage) return nothingFound();
  const notMeasured = (check: keyof typeof NOT_MEASURABLE): Finding => unchecked(check, HEADLINE_UNCHECKED[check], NOT_MEASURABLE[check]);
  return [
    judgeMarks(results, coverage),
    judgeOrder(results, found.events, coverage),
    found.alignment.flipped
      ? unchecked("hem", HEADLINE_UNCHECKED.hem, "The print is upside down, so we cannot tell where its hem should be.", { tolerance: T.hemRows })
      : judgeHem(readHem(image, hemStarts(found), design)),
    notMeasured("width"),
    notMeasured("print"),
    judgeColor(results, coverage),
    notMeasured("numbers"),
    { check: "place", unit: UNITS.place!, marks: [], ...judgePlace(image, before, found.alignment.flipped ? null : wornAt(design, found)) },
  ];
}

/** Bare fabric above the first stripe, on every line that was read. The grey strip covers the middle ones only. */
function wornAt(design: ShirtDesign, { placed, results }: Found): Worn {
  const top = results.filter((r): r is StripeResult & { seen: Seen } => r.seen !== null).reduce((a, b) => (b.seen.place < a.seen.place ? b : a));
  const yOf = ({ curve }: Placed, gy: number): number => curve.at(top.seen.place) + curve.slope(top.seen.place) * ((gy - design.originY) / design.pitchY - top.mark.row);
  const spots = (from: number, rows: number): Worn["chest"] => placed.flatMap((p) => {
    const whites = p.line.bars.flatMap((b) => (b.white ? [b.white] : []));
    if (whites.length === 0) return [];
    const light = medianRgb(whites);
    return Array.from({ length: rows }, (_, i) => ({ at: { x: p.line.x, y: yOf(p, from + i * 12) }, light }));
  });
  return {
    // From under the collar to just above the first stripe.
    chest: spots(172, 13),
    upper: spots(220, 4),
    shoulders: { x: median(placed.map((p) => p.line.x)), y: median(placed.map((p) => yOf(p, SHOULDERS))) },
    length: median(placed.map((p) => Math.abs(yOf(p, BODY.hemY) - yOf(p, BODY.shoulderY)))),
  };
}

/** Grows from 0.5 at the tolerance to 1 at twice the tolerance or at zero, then shrinks with missing evidence. */
const strength = (measured: number, tolerance: number, coverage: number): number =>
  clamp((0.5 + 0.5 * Math.min(1, Math.abs(Math.abs(measured) - tolerance) / tolerance)) * (0.55 + 0.45 * coverage), 0, 0.99);

const count = (n: number, one: string, many = `${one}s`): string => `${n} ${n === 1 ? one : many}`;
const quads = (marks: readonly StripeResult[]): Quad[] => marks.flatMap((m) => (m.quad ? [m.quad] : []));
const numbers = (marks: readonly StripeResult[]): string => {
  const list = marks.map((m) => m.number).sort((a, b) => a - b);
  return list.length > 6 ? `${list.slice(0, 5).join(", ")} and ${list.length - 5} more` : list.length > 1 ? `${list.slice(0, -1).join(", ")} and ${list.at(-1)}` : String(list[0]);
};
const capital = (s: string): string => s.charAt(0).toUpperCase() + s.slice(1);

function unseenNote(marks: readonly StripeResult[]): string {
  const hidden = marks.filter((m) => m.state === "hidden").length;
  const unreadable = marks.filter((m) => m.state === "unreadable").length;
  if (hidden + unreadable === 0) return "";
  const parts = [hidden ? `${hidden} hidden` : "", unreadable ? `${unreadable} unreadable` : ""].filter(Boolean);
  return ` Not counted: ${parts.join(" and ")}.`;
}

function judgeMarks(marks: readonly StripeResult[], coverage: number): Finding {
  const missing = marks.filter((m) => m.state === "missing");
  const repainted = marks.filter((m) => m.state === "changed");
  const bad = [...missing, ...repainted];
  const present = marks.filter((m) => m.state === "present" || m.state === "moved").length;
  const base = { measured: present, expected: marks.length, tolerance: 0, unit: "marks" as const };
  if (bad.length === 0) {
    if (coverage < T.minCoverageToPass) return unchecked("marks", "Too few stripes are in view to clear this one.", `We could read ${present} of ${marks.length}.${unseenNote(marks)}`, base);
    return { check: "marks", outcome: "ok", severity: "none", headline: "Every stripe in view survived.", because: `We found ${present} of ${marks.length} stripes.${unseenNote(marks)}`, ...base, confidence: clamp(0.5 + coverage * 0.49, 0, 0.99), marks: [], regions: [] };
  }
  const headline = missing.length && repainted.length
    ? `${count(missing.length, "stripe")} vanished and ${repainted.length} changed.`
    : missing.length ? `${count(missing.length, "stripe")} vanished.` : `${count(repainted.length, "stripe")} changed into something else.`;
  return {
    check: "marks", outcome: "changed", severity: bad.length >= Math.max(3, marks.length * 0.1) ? "major" : "minor", headline,
    because: [missing.length ? `Missing: ${numbers(missing)}.` : "", repainted.length ? `Changed: ${numbers(repainted)}.` : "", bad[0]!.note].filter(Boolean).join(" ") + unseenNote(marks),
    ...base, confidence: clamp(0.6 + 0.1 * bad.length, 0, 0.97), marks: bad.map((m) => m.id), regions: quads(bad),
  };
}

const EVENT_TEXT: Record<StripeEvent["what"], (e: StripeEvent) => string> = {
  "closed-up": (e) => `Stripe ${e.stripe + 1} is gone and its neighbors closed the gap.`,
  twice: (e) => `Stripe ${e.stripe + 1} is printed twice.`,
  extra: (e) => `An extra stripe is printed below stripe ${e.stripe + 1}.`,
};

function judgeOrder(marks: readonly StripeResult[], events: readonly StripeEvent[], coverage: number): Finding {
  const moved = marks.filter((m) => m.state === "moved");
  const placed = marks.filter((m) => m.state === "present" || m.state === "moved").length;
  const base = { measured: moved.length, expected: 0, tolerance: 0, unit: "marks" as const };
  if (moved.length === 0 && events.length === 0) {
    if (coverage < T.minCoverageToPass) return unchecked("order", HEADLINE_UNCHECKED.order, `Only ${placed} of ${marks.length} stripes are readable, too few to be sure of their order.`, base);
    return { check: "order", outcome: "ok", severity: "none", headline: "The stripes are in the right order.", because: `${placed} stripes match the printed color order, top to bottom.`, ...base, confidence: clamp(0.5 + coverage * 0.49, 0, 0.99), marks: [], regions: [] };
  }
  const flipped = moved[0]?.note === "The print is upside down.";
  const story = events.slice(0, 2).map((e) => EVENT_TEXT[e.what](e)).join(" ");
  return {
    check: "order", outcome: "changed", severity: moved.length > 2 || events.length > 0 ? "major" : "minor",
    headline: flipped ? "The print is upside down." : moved.length ? `${count(moved.length, "stripe")} moved to another place.` : story,
    because: flipped ? "The colors read bottom to top. The real shirt reads top to bottom." : moved.length ? `Moved: ${numbers(moved)}. ${story || moved[0]!.note}` : "The color order skips or repeats a stripe that the real shirt has once.",
    ...base, confidence: clamp(0.65 + 0.06 * (moved.length + events.length * 3), 0, 0.97), marks: moved.map((m) => m.id), regions: quads(moved),
  };
}


// ------------------------------------------------------------------ hem
/**
 * One walk per line, from the center of the lowest stripe seen. Starting inside a stripe means the walk never takes
 * that stripe for the hem band. Rows count from the top stripe we can see: when one in between vanished, the shirt
 * itself did not grow.
 */
function hemStarts({ results, placed }: Found): HemStart[] {
  const seen = results.filter((r): r is StripeResult & { seen: Seen } => r.seen !== null);
  if (seen.length === 0) return [];
  const top = seen.reduce((a, b) => (b.seen.place < a.seen.place ? b : a));
  const low = seen.reduce((a, b) => (b.seen.place > a.seen.place ? b : a));
  const row = low.seen.place - top.seen.place + top.mark.row;
  return low.seen.members.flatMap(({ line, bar }) => {
    const curve = placed.find((p) => p.line === line)?.curve;
    const perRow = curve ? curve.slope(low.seen.place) : line.pitch;
    const light = bar.white ?? medianRgb(line.bars.flatMap((b) => (b.white ? [b.white] : [])));
    if (!Number.isFinite(perRow) || perRow <= 0 || !light.every(Number.isFinite)) return [];
    return [{ p: { x: line.x, y: bar.y }, perRow: { x: 0, y: perRow }, row, light }];
  });
}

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
  const confidence = strength(size, T.hemRows, hem.complete / hem.rays.length);
  if (size <= T.hemRows) {
    return { check: "hem", outcome: "ok", severity: "none", headline: "The hem sits where it should.", because: `${walked} The edge is within ${size.toFixed(1)} rows of the design.`, ...base, confidence, marks: [], regions: [] };
  }
  const short = hem.offBy < 0;
  return {
    check: "hem", outcome: "changed", severity: size >= T.hemRowsMajor ? "major" : "minor",
    headline: `The preview makes the shirt ${size.toFixed(1)} rows too ${short ? "short" : "long"}.`,
    because: `${walked} Measured from the lowest stripe, the shirt ends ${size.toFixed(1)} rows ${short ? "above" : "below"} its real hem.`,
    ...base, confidence, marks: [], regions: hemRegions(hem),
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

// ------------------------------------------------------------------ color
const COLOR_NAME: Record<InkColor, string> = { ink: "black", violet: "violet", sky: "blue", green: "green", yellow: "yellow", pink: "pink" };

/** Black under strong light reads as dark grey, which is light, not a fib. Only a tint counts there. Same rule as read-shirt. */
const inkDistance = (lab: Oklab, ink: InkColor): number =>
  ink === "ink" ? colorDistance({ ...lab, L: COLOR_LAB.ink.L + Math.max(0, Math.abs(lab.L - COLOR_LAB.ink.L) - 0.12) }, COLOR_LAB.ink) : colorDistance(lab, COLOR_LAB[ink]);

/** Each stripe is read against the fabric right above and below it on every line, so shade and tinted light cancel. */
function judgeColor(results: readonly StripeResult[], coverage: number): Finding {
  const tolerance = T.colorDistance;
  const inks = COLOR_KEYS.flatMap((ink) => {
    const own = results.filter((r) => r.mark.color === ink && r.seen && (r.state === "present" || r.state === "moved"));
    const labs = own.flatMap((r) => r.seen!.members.flatMap((m) => (m.bar.lab && !m.bar.clipped ? [m.bar.lab] : [])));
    if (labs.length < S.minInkReadings) return [];
    const lab = medianLab(labs);
    return [{ ink, own, lab, off: inkDistance(lab, ink) }];
  });
  if (inks.length < S.minInks) return unchecked("color", HEADLINE_UNCHECKED.color, "Too few colors had clean white fabric beside them. We compare each color with the fabric next to it.", { tolerance });
  const worst = inks.reduce((a, b) => (b.off > a.off ? b : a));
  const off = inks.filter((i) => i.off > tolerance);
  const base = { measured: worst.off, expected: 0, tolerance, unit: "delta-e" as const };
  const confidence = strength(worst.off, tolerance, coverage);
  if (off.length === 0) {
    if (coverage < T.minCoverageToPass) return unchecked("color", HEADLINE_UNCHECKED.color, "Too few stripes are in view to clear every color.", base);
    return { check: "color", outcome: "ok", severity: "none", headline: "The colors are true.", because: `After correcting for the light, the largest difference is ${worst.off.toFixed(1)}, in ${COLOR_NAME[worst.ink]}.`, ...base, confidence, marks: [], regions: [] };
  }
  const affected = off.flatMap((i) => i.own);
  const names = off.map((i) => COLOR_NAME[i.ink]);
  return {
    check: "color", outcome: "changed", severity: worst.off >= T.colorDistanceMajor ? "major" : "minor",
    headline: off.length === inks.length ? "Every color shifted." : `${capital(names.length > 1 ? `${names.slice(0, -1).join(", ")} and ${names.at(-1)}` : names[0]!)} shifted.`,
    because: `${capital(COLOR_NAME[worst.ink])} came out ${describeShift(worst.lab, worst.ink)}. We compared it with the white fabric beside it, so shade and tinted light are already removed.`,
    ...base, confidence, marks: affected.map((m) => m.id), regions: quads(affected),
  };
}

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
