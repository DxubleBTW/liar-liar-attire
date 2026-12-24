/**
 * Checks a real product. We cannot print numbers on it, so we compare the preview with the product's own drawing,
 * using the test shirt on the same person as the ruler, and with that person's own photo.
 */
import { PRODUCT_CHECKS, type CheckId, type Finding, type Quad, type Reading } from "../domain";
import { hexToRgb, linearToOklab, rgbToOklab, toOklch, type Oklab } from "../image/color";
import { clamp, median, quantile, type Raster } from "../image/raster";
import { BODY, FABRIC, PALETTE, type Rect } from "../shirt/design";
import { divide, medianRgb, pixelAt } from "../detector/light";
import { THRESHOLDS_VERSION } from "../detector/thresholds";
import type { Calibration } from "./calibrate";
import { registered } from "./registration";
import { STEP, drawnSheet, dyeDistance, dyesOf, labAt, labsOf, middle, wornSheet, type Dye, type Sheet } from "./flatten";
import { bestMatch, bestShape, contrast, type Match, type Window } from "./match";
import { judgeOutfit } from "./outfit";
import { trousersOf, walkToHem, widthAt, type HemWalk } from "./outline";
import { judgeWorn } from "./worn";

/** Tolerances for simulated pictures. These have not been validated on live results. */
export const PRODUCT_LIMITS = {
  /** Lightness counts for 60 percent here, because shade changes it most. Honest pictures stayed under 2.5. */
  color: 4.5,
  colorMajor: 9,
  /** Percent of the garment's length. */
  length: 6,
  lengthMajor: 14,
  /** Percent of the garment's width. Loose fabric and folds move an outline by about 3 percent. */
  width: 6,
  /** Sparse rows with this much disagreement often include an arm or the wall. */
  widthSpread: 0.2,
  /** A wide grid alone can be a loose fit. Check the original hem before trusting its height. */
  stretch: 5,
  /** Compare blurred regions. Small changes in light and facial detail are normal. */
  registration: { channelDifference: 28, changedShare: 0.065 },
  widthMajor: 18,
  /** Agreement with the drawing, from -1 to 1. */
  tileFit: 0.5,
  /** The same when only shapes are compared, which chance matches more easily. */
  shapeFit: 0.62,
  /** Share of patterned tiles that must agree. */
  tilesAgree: 0.6,
  logoFit: 0.55,
  /** Allow two samples of registration error before calling an emblem displaced. */
  logoShift: 2,
  /** A nearly symmetric design can match either way. Require a clear advantage for the reflection. */
  mirrorGain: 0.05,
  /** Ink can soften at the edges. A solid part should keep its color. */
  logoColor: 10,
  /** A patch must span several samples in both directions to rule out seams and blur. */
  patchSize: 10,
  /** Ignore a few isolated good samples within a large damaged area. */
  patchShare: 0.85,
  /** At least two thirds of a 6 by 4 sample window must disagree to rule out soft edges. */
  logoPart: 16,
  /** Larger than normal shade and JPEG errors on the printed fabric. */
  patchColor: 13,
  /** Smaller shifts of a color boundary occur naturally around folds. */
  bandShift: 3,
  /** OKLab units x 100. Less than this is plain fabric with folds. */
  plain: 5,
} as const;
const L = PRODUCT_LIMITS;
const SHIRT_DYES: readonly Dye[] = [FABRIC, ...Object.values(PALETTE)].map((hex) => ({ lab: rgbToOklab(...hexToRgb(hex)), share: 0.5 }));

export interface ProductDrawing {
  flat: Raster;
  scale: number;
  hemY: number;
  logo: Rect | null;
  stripes: number | null;
}

export interface ProductPictures {
  /** The try-on. */
  image: Raster;
  /** The photo that went in. Null when we no longer have it. */
  before: Raster | null;
  /** From the test shirt on the same person. Null when there is none we can trust. */
  calibration: Calibration | null;
}

const UNIT: Record<string, Finding["unit"]> = { place: "percent", color: "delta-e", length: "percent", silhouette: "percent", print: "ratio", logo: "ratio", outfit: "percent" };
const CANNOT: Record<string, string> = {
  place: "We could not check if the top was put on.",
  color: "We could not check the color.",
  length: "We could not check the length.",
  silhouette: "We could not check the outline.",
  print: "We could not check the print.",
  logo: "We could not check the emblem.",
  outfit: "We could not check the rest of the outfit.",
};

type Body = Omit<Finding, "check" | "unit" | "marks">;
const finding = (check: CheckId, body: Body): Finding => ({ check, unit: UNIT[check]!, marks: [], ...body });
const unchecked = (check: CheckId, because: string, extra: Partial<Body> = {}): Finding =>
  finding(check, { outcome: "unchecked", severity: "none", headline: CANNOT[check]!, because, measured: null, expected: null, tolerance: null, confidence: 0, regions: [], ...extra });
const sureness = (size: number, limit: number): number => clamp(0.5 + 0.45 * Math.min(1, Math.abs(size - limit) / limit), 0, 0.95);

export function readProduct(pictures: ProductPictures, drawing: ProductDrawing): Reading {
  const started = performance.now();
  const findings = judge(pictures, drawing);
  return {
    kind: "product",
    thresholdsVersion: THRESHOLDS_VERSION,
    imageWidth: pictures.image.width,
    imageHeight: pictures.image.height,
    findings: PRODUCT_CHECKS.flatMap((check) => findings.find((f) => f.check === check) ?? []),
    marks: [],
    measuredInMs: performance.now() - started,
  };
}

function judge({ image, before, calibration: cal }: ProductPictures, drawing: ProductDrawing): Finding[] {
  const wanted: CheckId[] = ["place", "color", "length", "silhouette", "print", ...(drawing.logo ? (["logo"] as const) : []), "outfit"];
  if (!cal) return wanted.map((c) => unchecked(c, "There is no test shirt we can trust for this person, so we have no ruler and no color card."));
  if (Math.abs(cal.image.width / cal.image.height - image.width / image.height) > 0.01) return wanted.map((c) => unchecked(c, "This picture has a different shape than the test-shirt picture, so the ruler does not fit."));

  if (!before) return wanted.map(c => unchecked(c, "We need the original photo to check that the pictures line up."));
  if (!registered(before, image, L.registration) || !registered(before, cal.image, L.registration)) {
    return wanted.map(c => unchecked(c, "The pictures do not line up with the original photo, so we cannot compare the garment."));
  }
  if (cal.bent.shape || compressed(before, cal)) return wanted.map(c => unchecked(c, "The test shirt changed shape, so we cannot use it as a ruler."));
  const place = finding("place", judgeWorn(image, before, cal, drawing));
  if (place.outcome === "changed") {
    const nothing = wanted.filter((c) => c !== "place" && c !== "outfit").map((c) => unchecked(c, "The top was not put on, so there is nothing to compare."));
    return [place, ...nothing, finding("outfit", judgeOutfit(image, before, cal, drawing.hemY))];
  }
  const box = { left: cal.span.left, right: cal.span.right, top: 300, bottom: drawing.hemY - 16 };
  const drawn = drawnSheet(drawing.flat, drawing.scale, box);
  const worn = wornSheet(image, cal, box);
  const seen = [...labsOf(worn)];
  if (seen.length < drawn.cols * drawn.rows * 0.35) return wanted.map((c) => unchecked(c, "Too little of the garment is in view."));

  const recipe = dyesOf([...labsOf(drawn)]);
  const upper = [...labsOf({ ...worn, lab: worn.lab.slice(0, Math.floor(worn.rows * 0.7) * worn.cols * 3) })];
  const palette = dyesOf(upper);
  const shift = bestMatch(drawn, worn, { c: 4, r: 4, w: drawn.cols - 8, h: drawn.rows - 8 }, 6);
  const around = judgeOutfit(image, before, cal, drawing.hemY);
  const length = judgeLength(image, before, cal, palette, drawing, around.outcome === "changed");
  // A garment drawn too long covers more of the trousers. That is the length fib, not a second one.
  const extra = length.outcome === "changed" && length.measured !== null ? Math.max(0, length.measured / 100) * (drawing.hemY - BODY.shoulderY) : 0;
  const outfit = finding("outfit", extra ? judgeOutfit(image, before, cal, drawing.hemY + extra) : around);
  // A longer or shorter shirt may carry its print along. That is one fib, not two.
  const stretch = length.outcome === "changed" && length.measured !== null ? 1 + length.measured / 100 : 1;
  const sheets = stretch === 1 ? [drawn] : [drawn, drawnSheet(drawing.flat, drawing.scale, box, stretch)];
  const color = judgeColor(cal, drawn, worn, recipe, shift);
  const findings = [
    place,
    color,
    length,
    judgeOutline(image, before, cal, palette, drawing),
    judgePrint(cal, sheets, worn, drawing, shift, color.outcome === "changed"),
    outfit,
  ];
  if (drawing.logo) findings.push(judgeLogo(image, cal, drawing, drawing.logo, color.outcome === "changed"));
  return findings;
}

/** A wide grid may actually be short. Look for trousers already visible above its predicted hem. */
function compressed(before: Raster, cal: Calibration): boolean {
  if ((cal.widthChange ?? 0) <= L.stretch) return false;
  const below = trousersOf(before, cal);
  if (!below) return false;
  const chest = cal.at(BODY.center, 600);
  const top = pixelAt(before, chest.x, chest.y);
  if (!top || dyeDistance(linearToOklab(...divide(top, cal.light(BODY.center, 600))), below) < 8) return false;
  return [-100, 0, 100].every(dx => {
    const x = BODY.center + dx, y = BODY.hemY - 85;
    const p = cal.at(x, y);
    const rgb = pixelAt(before, p.x, p.y);
    return rgb && dyeDistance(linearToOklab(...divide(rgb, cal.light(x, y))), below) < 5;
  });
}

// ------------------------------------------------------------------ color
function judgeColor(cal: Calibration, drawn: Sheet, worn: Sheet, recipe: readonly Dye[], shift: Match | null): Finding {
  if (cal.bent.color) return unchecked("color", "The test shirt's own colors shifted on this person, so it cannot serve as a color card.", { tolerance: L.color });
  if (recipe.length === 0) return unchecked("color", "The product drawing has no area of solid color.", { tolerance: L.color });
  const found = dyesOf([...labsOf(worn)], 0.05);
  const lined = shift !== null && shift.fit > 0.4;
  if (recipe.length > 1 && !lined && recipe.some((dye) => found.some((f) => dyeDistance(f.lab, dye.lab) <= L.color * 2))) {
    return unchecked("color", "The print does not line up with the drawing, so its colors cannot be compared one by one. See the print check.", { tolerance: L.color });
  }
  const compared = recipe.map((dye) => {
    const inPlace = samplesOf(drawn, worn, dye, lined ? shift : { dc: 0, dr: 0 });
    const options = [...(inPlace.length > 20 ? [middle(inPlace)] : []), ...found.map((f) => f.lab)];
    if (options.length === 0) return null;
    // A print that slid or was redrawn is not a color change, so any matching dye on the garment counts.
    const best = options.map((lab) => ({ lab, off: dyeDistance(lab, dye.lab) })).reduce((a, b) => (b.off < a.off ? b : a));
    return { dye, ...best };
  }).filter((c): c is NonNullable<typeof c> => c !== null);
  const worst = compared.reduce<(typeof compared)[number] | null>((a, b) => (!a || b.off > a.off ? b : a), null);
  if (!worst) return unchecked("color", "No clean area of the fabric was in view.", { tolerance: L.color });
  const base = { measured: worst.off, expected: 0, tolerance: L.color, confidence: sureness(worst.off, L.color) };
  if (worst.off <= L.color) {
    return finding("color", { outcome: "ok", severity: "none", headline: "The color matches the product.", because: `With this person's light removed, the largest difference is ${worst.off.toFixed(1)}. The test shirt on the same person told us what white looks like here.`, regions: [], ...base });
  }
  return finding("color", {
    outcome: "changed", severity: worst.off >= L.colorMajor ? "major" : "minor", headline: `The ${nameOf(worst.dye.lab)} came out ${shiftWords(worst.lab, worst.dye.lab)}.`,
    because: `It is ${worst.off.toFixed(0)} color units away from the product drawing, with this person's light already removed. Under ${L.color} is hard to see.`,
    regions: [boxQuad(cal, worn)], ...base,
  });
}

/** Worn samples where the drawing shows this dye, away from its edges. */
function samplesOf(drawn: Sheet, worn: Sheet, dye: Dye, shift: { dc: number; dr: number }): Oklab[] {
  const same = (c: number, r: number): boolean => {
    const v = labAt(drawn, c, r);
    return v !== null && dyeDistance(v, dye.lab) < 5;
  };
  const out: Oklab[] = [];
  for (let r = 1; r < drawn.rows - 1; r++) {
    for (let c = 1; c < drawn.cols - 1; c++) {
      if (!same(c, r) || !same(c - 1, r) || !same(c + 1, r) || !same(c, r - 1) || !same(c, r + 1)) continue;
      const v = labAt(worn, c + shift.dc, r + shift.dr);
      if (v) out.push(v);
    }
  }
  return out;
}

function nameOf(lab: Oklab): string {
  const { L: light, C, h } = toOklch(lab);
  if (C < 0.03) return light > 0.85 ? "white" : light < 0.35 ? "black" : "grey";
  const names: readonly (readonly [number, string])[] = [[25, "pink"], [55, "orange"], [105, "yellow"], [165, "green"], [215, "teal"], [280, "blue"], [330, "purple"], [361, "pink"]];
  return names.find(([until]) => h < until)![1];
}

function shiftWords(seen: Oklab, want: Oklab): string {
  const [s, w] = [toOklch(seen), toOklch(want)];
  const turn = Math.abs(((s.h - w.h + 540) % 360) - 180);
  const parts = [
    { size: Math.abs(s.C - w.C) * 100, word: s.C < w.C ? "duller" : "stronger" },
    { size: Math.abs(s.L - w.L) * 60, word: s.L < w.L ? "darker" : "lighter" },
    { size: Math.min(s.C, w.C) * 200 * Math.sin((turn * Math.PI) / 360), word: `closer to ${nameOf(seen)}` },
  ].sort((a, b) => b.size - a.size);
  return parts.filter((p) => p.size > parts[0]!.size * 0.55 && p.word !== `closer to ${nameOf(want)}`).slice(0, 2).map((p) => p.word).join(" and ") || parts[0]!.word;
}

// ------------------------------------------------------------------ length
const HEM_REASON: Record<Exclude<HemWalk["why"], "found">, string> = {
  "picture-edge": "The picture ends before the garment does.",
  "same-color": "The garment and what is below it look too alike to find the hem.",
  unclear: "We could not see where the garment ends.",
};

function judgeLength(image: Raster, before: Raster, cal: Calibration, palette: readonly Dye[], { hemY }: ProductDrawing, repainted: boolean): Finding {
  if (palette.length === 0) return unchecked("length", "We could not learn the garment's colors in this picture.", { tolerance: L.length });
  const { left, right } = cal.span;
  const [old, now] = [trousersOf(before, cal), repainted ? trousersOf(image, cal) : null];
  // When the engine repainted the trousers, the new ones mark the hem. A color the garment has too marks nothing.
  const below = [old, now && palette.every((dye) => dyeDistance(dye.lab, now) >= 8) ? now : null].filter((lab): lab is Oklab => lab !== null);
  const walks = [0.12, 0.25, 0.38, 0.5, 0.62, 0.75, 0.88].map((t) => walkToHem(image, before, cal, palette, left + (right - left) * t, hemY, below));
  const ends = walks.flatMap((w) => (w.endsAt === null ? [] : [w.endsAt]));
  const at = median(ends);
  const spread = ends.length ? median(ends.map((e) => Math.abs(e - at))) : Infinity;
  if (ends.length < 4 || spread > 45) {
    const reasons = walks.flatMap((w) => (w.why === "found" ? [] : [w.why]));
    const main = reasons.sort((a, b) => reasons.filter((r) => r === b).length - reasons.filter((r) => r === a).length)[0];
    return unchecked("length", main ? HEM_REASON[main] : "Different parts of the hem gave different answers.", { tolerance: L.length });
  }
  const off = ((at - hemY) / (hemY - BODY.shoulderY)) * 100;
  const size = Math.abs(off);
  const base = { measured: off, expected: 0, tolerance: L.length, confidence: sureness(size, L.length) };
  if (size <= L.length) return finding("length", { outcome: "ok", severity: "none", headline: "The length is right.", because: `The hem falls within ${Math.max(1, Math.round(size))} percent of where the test shirt says it should on this body.`, regions: [], ...base });
  const short = off < 0;
  return finding("length", {
    outcome: "changed", severity: size >= L.lengthMajor ? "major" : "minor", headline: `The preview shows it ${size.toFixed(0)} percent ${short ? "shorter" : "longer"} than it is.`,
    because: `Using the test shirt on this person as a ruler, the hem sits ${short ? "above" : "below"} its real place.`,
    regions: [[cal.at(left, Math.min(at, hemY)), cal.at(right, Math.min(at, hemY)), cal.at(right, Math.max(at, hemY)), cal.at(left, Math.max(at, hemY))]], ...base,
  });
}

// ------------------------------------------------------------------ outline
function judgeOutline(image: Raster, before: Raster, cal: Calibration, palette: readonly Dye[], { hemY }: ProductDrawing): Finding {
  const tolerance = L.width;
  if (palette.length === 0) return unchecked("silhouette", "We could not learn the garment's colors in this picture.", { tolerance });
  const reach = Math.round(image.width * 0.34);
  // An arm in front of the shirt would pass for its edge, so those lines are skipped.
  const free = (gy: number): boolean => [0.1, 0.3, 0.5, 0.7, 0.9].every((t) => !cal.covered(cal.span.left + (cal.span.right - cal.span.left) * t, gy));
  const rows = [560, 600, 640, 680, 720, 760, 800, 840, 880, 920, 960, 1000, 1040].filter((gy) => gy < hemY - 120 && free(gy)).flatMap((gy) => {
    const center = cal.at(BODY.center, gy);
    const light = cal.light(BODY.center, gy);
    const worn = widthAt(image, before, center, palette, light, reach);
    const photo = [[-4, 0], [0, 0], [4, 0], [0, 4]].map(([dx, dy]) => pixelAt(before, center.x + dx!, center.y + dy!)).filter((c): c is NonNullable<typeof c> => c !== null);
    const tee = photo.length ? [{ lab: linearToOklab(...divide(medianRgb(photo), light)), share: 1 }] : [];
    const own = tee.length ? widthAt(before, before, center, tee, light, reach) : null;
    // The printed squares show how far the shirt reaches at least. An edge found inside them is no edge.
    const [from, to] = [cal.at(cal.span.left, gy).x, cal.at(cal.span.right, gy).x];
    const edge = widthAt(cal.image, before, center, SHIRT_DYES, light, reach);
    const shirt = edge && edge.left <= from + 3 && edge.right >= to - 3 ? edge : null;
    return worn ? [{ worn, own, shirt, gy }] : [];
  });
  if (rows.length < 3) return unchecked("silhouette", "The garment's edge is hard to tell from the background or the arms.", { tolerance });
  const wide = (w: { left: number; right: number }): number => w.right - w.left;
  // A garment can hang wider than the body in it, never narrower.
  const against = rows.flatMap((r) => (r.own && wide(r.own) > 0 ? [wide(r.worn) / wide(r.own)] : []));
  const slim = against.length >= 3 ? (median(against) - 1) * 100 : 0;
  // The test shirt has the same cut, so on the same body it is the honest width.
  const besideShirt = rows.flatMap((r) => (r.shirt ? [wide(r.worn) / wide(r.shirt)] : []));
  if (besideShirt.length < 3 && slim > -tolerance) return unchecked("silhouette", "We could not see the edges of the test shirt on this person, so there is nothing to compare the width with.", { tolerance });
  const lower = rows.flatMap(r => r.gy >= 840 && r.shirt ? [wide(r.worn) / wide(r.shirt)] : []);
  // Arms can merge with pale sleeves. The lower torso is clear of both.
  const reliable = lower.length >= 4 ? lower : besideShirt;
  if (reliable.length < 6 && Math.max(...reliable) - Math.min(...reliable) > L.widthSpread &&
      reliable.some(ratio => Math.abs(ratio - 1) <= tolerance / 100)) {
    return unchecked("silhouette", "Different parts of the outline gave conflicting widths.", { tolerance });
  }
  const off = reliable.length >= 3 ? (median(reliable) - 1) * 100 : slim;
  const size = Math.abs(off);
  const base = { measured: off, expected: 0, tolerance, confidence: sureness(size, tolerance) };
  if (size <= tolerance) return finding("silhouette", { outcome: "ok", severity: "none", headline: "The torso width matches.", because: "The measured width is within the allowed range for this person.", regions: [], ...base });
  const [top, bottom] = [rows[0]!.worn, rows.at(-1)!.worn];
  return finding("silhouette", {
    outcome: "changed", severity: size >= L.widthMajor ? "major" : "minor", headline: off < 0 ? `The preview slimmed the outline by ${size.toFixed(0)} percent.` : `The garment looks ${size.toFixed(0)} percent wider than it is.`,
    because: off < 0 ? "The torso looks narrower than expected on this person." : "It is wider than the test shirt says this garment can be on this body.",
    regions: [[{ x: top.left, y: top.y }, { x: top.right, y: top.y }, { x: bottom.right, y: bottom.y }, { x: bottom.left, y: bottom.y }]], ...base,
  });
}

// ------------------------------------------------------------------ print
/** Count neighboring mismatches, ignoring boundaries where the drawing contains either dye. */
function wrongPatch(drawn: Sheet, worn: Sheet, shift: Match | null, logo: Rect | null): Window | null {
  const size = L.patchSize;
  const mask = new Uint8Array(worn.rows * worn.cols);
  const lined = shift && shift.fit > 0.45 ? shift : null;
  const dyes = dyesOf([...labsOf(drawn)], 0.03);
  for (let r = 3; r < worn.rows - 6; r++) for (let c = 2; c < worn.cols - 2; c++) {
    const p = labAt(worn, c, r);
    if (!p || (logo && touches(drawn, { c, r, w: 1, h: 1 }, logo))) continue;
    if (dyes.some(d => dyeDistance(p, d.lab) < L.patchColor)) {
      if (!lined) continue;
      let nearby = false;
      for (let y = -2; y <= 2 && !nearby; y++) for (let x = -2; x <= 2; x++) {
        const q = labAt(drawn, c - lined.dc + x, r - lined.dr + y);
        if (q && dyeDistance(p, q) < L.patchColor) { nearby = true; break; }
      }
      if (nearby) continue;
    }
    mask[r * worn.cols + c] = 1;
  }
  for (let r = 0; r + size <= worn.rows; r += 3) for (let c = 0; c + size <= worn.cols; c += 3) {
    let count = 0;
    for (let y = r; y < r + size; y++) for (let x = c; x < c + size; x++) count += mask[y * worn.cols + x]!;
    if (count >= size * size * L.patchShare) return { c, r, w: size, h: size };
  }
  return null;
}

function judgePrint(cal: Calibration, sheets: readonly Sheet[], worn: Sheet, { stripes, logo }: ProductDrawing, shift: Match | null, recolored: boolean): Finding {
  const drawn = sheets[0]!;
  // A dye change across the whole garment already has a finding of its own.
  const patch = !recolored && sheets.length === 1 ? wrongPatch(drawn, worn, shift, logo) : null;
  if (patch) return finding("print", {
    outcome: "changed", severity: "major", headline: "Part of the fabric has a different color.",
    because: "A patch of color appears where the product drawing has none of that color.",
    measured: null, expected: null, tolerance: null, confidence: 0.85, regions: [tileQuad(cal, worn, patch)],
  });

  const size = 20;
  const tiles: Window[] = [];
  for (let r = 2; r + size <= drawn.rows; r += size) for (let c = 0; c + size <= drawn.cols; c += size) tiles.push({ c, r, w: size, h: size });
  // The emblem has its own check, so its place says nothing about the all-over print.
  const outside = tiles.filter((t) => !logo || !touches(drawn, t, logo));
  const patterned = outside.filter((t) => contrast(drawn, t) > L.plain);
  const oneBand = patterned.length > 0 && patterned.every(t => t.r === patterned[0]!.r);
  if (oneBand && sheets.length === 1 && shift && shift.fit > 0.8 && Math.abs(shift.dr) >= L.bandShift) {
    return finding("print", {
      outcome: "changed", severity: "minor", headline: "The color band moved.",
      because: "The colors meet at a different height than on the product.",
      measured: null, expected: null, tolerance: null, confidence: 0.8, regions: [boxQuad(cal, worn)],
    });
  }
  if (patterned.length < 3) return judgePlain(cal, worn, outside.filter((t) => !patterned.includes(t)));
  const matches = patterned.map((t) => ({ t, m: tileMatch(sheets, worn, t) })).filter((x): x is { t: Window; m: Match } => x.m !== null);
  if (matches.length < Math.max(3, patterned.length * 0.4)) return unchecked("print", "Too little of the print is in view.", { tolerance: L.tilesAgree });
  const bad = matches.filter((x) => x.m.fit < L.tileFit);
  const agree = 1 - bad.length / matches.length;
  const counted = stripes && sheets.length === 1 ? countStripes(worn) : null;
  const wrongCount = counted !== null && stripes !== null && counted !== stripes && Math.abs(counted - stripes) <= stripes;
  const base = { measured: agree, expected: 1, tolerance: L.tilesAgree, confidence: clamp(0.5 + Math.abs(agree - L.tilesAgree), 0, 0.95) };
  const cluster = bad.some(({ t }) => bad.filter(({ t: other }) => Math.abs(t.c - other.c) + Math.abs(t.r - other.r) === size).length >= 2);
  if (agree >= L.tilesAgree && !wrongCount && !cluster) {
    return finding("print", { outcome: "ok", severity: "none", headline: stripes ? `All ${stripes} stripes are there.` : "The print matches the product.", because: `Laid flat, ${matches.length - bad.length} of ${matches.length} areas of the print line up with the product drawing.`, regions: [], ...base });
  }
  return finding("print", {
    outcome: "changed", severity: wrongCount || agree < L.tilesAgree / 2 ? "major" : "minor",
    headline: wrongCount ? `The preview shows ${counted} stripes. The product has ${stripes}.` : "The print was redrawn.",
    because: wrongCount ? "We counted them from shoulder to hem down the middle of the garment." : `Laid flat, only ${matches.length - bad.length} of ${matches.length} areas line up with the product drawing.`,
    regions: (bad.length ? bad : matches).map((x) => tileQuad(cal, worn, x.t)), ...base,
  });
}

/** Same print, same colors first. If that fails, the same shapes in any color still count: color has its own check. */
function tileMatch(sheets: readonly Sheet[], worn: Sheet, t: Window): Match | null {
  const direct = sheets.map((s) => bestMatch(s, worn, t, 5)).filter((m): m is Match => m !== null);
  if (direct.length === 0) return null;
  const best = direct.reduce((a, b) => (b.fit > a.fit ? b : a));
  if (best.fit >= L.tileFit || contrast(worn, t) < L.plain) return best;
  const shape = sheets.map((s) => bestShape(s, worn, t, 5)).reduce((a, b) => (b.fit > a.fit ? b : a));
  return shape.fit >= L.shapeFit ? shape : best;
}

const touches = (s: Sheet, t: Window, r: Rect): boolean => {
  const [x0, y0] = [s.left + t.c * STEP, s.top + t.r * STEP];
  return x0 < r.x + r.w + 24 && x0 + t.w * STEP > r.x - 24 && y0 < r.y + r.h + 24 && y0 + t.h * STEP > r.y - 24;
};

function judgePlain(cal: Calibration, worn: Sheet, tiles: readonly Window[]): Finding {
  // Folds shade fabric smoothly. A print that should not be there has contrast in color as well.
  const loud = tiles.filter((t) => contrast({ ...worn, lab: colorOnly(worn.lab) }, t) > L.plain);
  const share = tiles.length ? loud.length / tiles.length : 0;
  const base = { measured: 1 - share, expected: 1, tolerance: 0.8, confidence: clamp(0.6 + Math.abs(share - 0.2), 0, 0.9) };
  if (share <= 0.2) return finding("print", { outcome: "ok", severity: "none", headline: "Plain, as it should be.", because: "The product has no all-over print, and the preview did not add one.", regions: [], ...base });
  return finding("print", { outcome: "changed", severity: "major", headline: "A pattern appeared on a plain garment.", because: `${loud.length} of ${tiles.length} areas show color contrast the product does not have.`, regions: loud.map((t) => tileQuad(cal, worn, t)), ...base });
}

const colorOnly = (lab: Float32Array): Float32Array => lab.map((v, i) => (i % 3 === 0 && !Number.isNaN(v) ? 0 : v));

/** Counts dark bands down three lines near the middle. All must agree, or we do not claim a number. */
function countStripes(worn: Sheet): number | null {
  const counts = [0.35, 0.5, 0.65].map((t) => {
    const c = Math.round((worn.cols - 1) * t);
    const line = Array.from({ length: worn.rows }, (_, r) => median([-1, 0, 1].flatMap((d) => labAt(worn, c + d, r)?.L ?? [])));
    if (line.filter(Number.isNaN).length > 3) return null;
    const known = line.filter((v) => !Number.isNaN(v));
    const [lo, hi] = [quantile(known, 0.12), quantile(known, 0.88)];
    if (hi - lo < 0.12) return 0;
    let dark = false;
    let n = 0;
    for (const v of known) {
      if (!dark && v < lo + (hi - lo) * 0.38) {
        dark = true;
        n++;
      } else if (dark && v > lo + (hi - lo) * 0.62) dark = false;
    }
    return n;
  });
  return counts[0] !== null && counts.every((c) => c === counts[0]) ? counts[0]! : null;
}

// ------------------------------------------------------------------ logo
function judgeLogo(image: Raster, cal: Calibration, drawing: ProductDrawing, logo: Rect, recolored: boolean): Finding {
  const tolerance = L.logoFit;
  const margin = 56;
  const box = { left: logo.x - margin, right: logo.x + logo.w + margin, top: logo.y - margin, bottom: logo.y + logo.h + margin };
  const drawn = drawnSheet(drawing.flat, drawing.scale, box);
  const worn = wornSheet(image, cal, box);
  const quad: Quad = [cal.at(logo.x, logo.y), cal.at(logo.x + logo.w, logo.y), cal.at(logo.x + logo.w, logo.y + logo.h), cal.at(logo.x, logo.y + logo.h)];
  const inner: Window = { c: 4, r: 4, w: drawn.cols - 8, h: drawn.rows - 8 };
  const direct = bestMatch(drawn, worn, inner, 6);
  if (!direct) return unchecked("logo", "Something covers the place where the emblem belongs.", { tolerance });
  const left = contrast(worn, inner) / Math.max(1, contrast(drawn, inner));
  const shape = direct.fit < tolerance && left > 0.3 ? bestShape(drawn, worn, inner, 6) : null;
  const match = shape && shape.fit >= 0.7 ? shape : direct;
  const base = { measured: match.fit, expected: 1, tolerance, confidence: sureness(match.fit, tolerance) };
  if (match.fit >= tolerance && left > 0.12) {
    const reflected = drawn.lab.map((_, i) => {
      const col = Math.floor(i / 3) % drawn.cols;
      return drawn.lab[i + 3 * (drawn.cols - 1 - 2 * col)]!;
    });
    const mirror = bestMatch({ ...drawn, lab: reflected }, worn, inner, 2, match);
    if (mirror && mirror.fit > match.fit + L.mirrorGain) return finding("logo", {
      outcome: "changed", severity: "major", headline: "The emblem is reversed.",
      because: "The emblem matches the drawing better when flipped from left to right.",
      regions: [quad], ...base,
    });
    const moved = Math.hypot(match.dc, match.dr) > L.logoShift;
    const detail = emblemDetail(drawn, worn, match, recolored);
    if (moved || detail) return finding("logo", {
      outcome: "changed", severity: "major", headline: moved ? "The emblem moved." : "Part of the emblem changed.",
      because: moved ? "The emblem sits away from its place on the product." : "A section of the emblem no longer has the same shape or ink color.",
      regions: [quad], ...base,
    });
    return finding("logo", { outcome: "ok", severity: "none", headline: "The emblem is intact.", because: `Its shape agrees ${Math.round(match.fit * 100)} percent with the product drawing.`, regions: [], ...base });
  }
  const gone = left < 0.3;
  return finding("logo", {
    outcome: "changed", severity: "major", headline: gone ? "The emblem is gone." : "The emblem was redrawn.",
    because: gone ? "Its place on the chest is in plain view, and there is only plain fabric." : `Its shape agrees only ${Math.max(0, Math.round(match.fit * 100))} percent with the product drawing.`,
    regions: [quad], ...base,
  });
}

/** Compare solid ink and nearby background separately so a missing small part cannot hide in a good overall score. */
function emblemDetail(drawn: Sheet, worn: Sheet, match: Match, recolored: boolean): boolean {
  const fabric = dyesOf([...labsOf(drawn)])[0];
  if (!fabric) return false;
  // A new background dye belongs to the fabric check. The ink still has to match the drawing.
  const background = recolored ? dyesOf([...labsOf(worn)])[0] ?? fabric : fabric;
  for (let r = 5; r + 4 <= drawn.rows - 4; r += 2) for (let c = 5; c + 6 <= drawn.cols - 4; c += 3) {
    let wrong = 0;
    for (let y = r; y < r + 4; y++) for (let x = c; x < c + 6; x++) {
      const a = labAt(drawn, x, y), b = labAt(worn, x + match.dc, y + match.dr);
      if (!a || !b || dyeDistance(a, b) < L.logoColor) continue;
      if (dyeDistance(a, fabric.lab) > 18 || dyeDistance(b, background.lab) > 18) wrong++;
    }
    if (wrong >= L.logoPart) return true;
  }
  return false;
}

// ------------------------------------------------------------------ helpers
const tileQuad = (cal: Calibration, s: Sheet, t: Window): Quad => {
  const [x0, x1, y0, y1] = [s.left + t.c * STEP, s.left + (t.c + t.w) * STEP, s.top + t.r * STEP, s.top + (t.r + t.h) * STEP];
  return [cal.at(x0, y0), cal.at(x1, y0), cal.at(x1, y1), cal.at(x0, y1)];
};
const boxQuad = (cal: Calibration, s: Sheet): Quad => tileQuad(cal, s, { c: 0, r: 0, w: s.cols, h: s.rows });
