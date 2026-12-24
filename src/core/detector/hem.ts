/** Walks down the bare strips between columns until the shirt ends, passing the dark hem band on the way. */
import type { Rgb } from "../image/color";
import { median, type Raster } from "../image/raster";
import type { Point } from "../domain";
import { BODY, HEM_BAND, type ShirtDesign } from "../shirt/design";
import { classify, pixelAt, type Material } from "./light";

export interface HemStart {
  p: Point;
  /** Picture movement for one row down the shirt. */
  perRow: Point;
  /** Printed row the walk starts from. May be fractional. */
  row: number;
  light: Rgb;
}

export interface HemRay {
  from: Point;
  perRow: Point;
  /** Rows between where the fabric ends and where the design says it should. Negative is short. */
  offBy: number | null;
  stoppedBy: "end-of-shirt" | "no-band" | "picture-edge" | "skin" | "nothing";
  /** Where the fabric ends, and where it should. */
  found: Point | null;
  expected: Point;
}

export interface HemReading {
  rays: HemRay[];
  /** Median over the walks that saw both the band and the edge below it. */
  offBy: number | null;
  complete: number;
  /** Typical disagreement between walks, in rows. */
  spread: number;
}

interface Run { what: Material; start: number; end: number }

export function readHem(image: Raster, starts: readonly HemStart[], design: ShirtDesign): HemReading {
  const rays = starts.map((s) => walk(image, s, design));
  const complete = rays.flatMap((r) => (r.offBy === null ? [] : [r.offBy]));
  const offBy = complete.length ? median(complete) : null;
  return { rays, offBy, complete: complete.length, spread: offBy === null ? 0 : median(complete.map((v) => Math.abs(v - offBy))) };
}

function walk(image: Raster, { p, perRow, row, light }: HemStart, design: ShirtDesign): HemRay {
  const startY = design.originY + row * design.pitchY;
  const expected = (BODY.hemY - startY) / design.pitchY;
  const bandRows = (HEM_BAND.bottom - HEM_BAND.top) / design.pitchY;
  const step = 0.5 / Math.max(1, Math.hypot(perRow.x, perRow.y));
  const point = (d: number): Point => ({ x: p.x + perRow.x * d, y: p.y + perRow.y * d });
  const ray = (stoppedBy: HemRay["stoppedBy"], end: number | null): HemRay => ({
    from: p, perRow, stoppedBy,
    offBy: end !== null && stoppedBy === "end-of-shirt" ? end - expected : null,
    found: end === null ? null : point(end),
    expected: point(expected),
  });

  let local = light;
  const runs: Run[] = [];
  for (let d = 0; d <= expected + 2.6; d += step) {
    const at = point(d);
    const color = pixelAt(image, at.x, at.y);
    const what = classify(color, local);
    // Follow slow changes of light down the shirt, but only while we are on fabric.
    if (what === "fabric" && color) local = [local[0] * 0.92 + color[0] * 0.08, local[1] * 0.92 + color[1] * 0.08, local[2] * 0.92 + color[2] * 0.08];
    const last = runs.at(-1);
    if (last && last.what === what) last.end = d + step;
    else runs.push({ what, start: d, end: d + step });
    if (what === "outside") break;
  }
  const solid = settle(runs);

  for (let i = 1; i + 1 < solid.length; i++) {
    const [above, band, rim, below] = [solid[i - 1]!, solid[i]!, solid[i + 1]!, solid[i + 2]];
    if (band.what !== "ink" || above.what !== "fabric" || rim.what !== "fabric") continue;
    const thickness = band.end - band.start;
    if (thickness < bandRows * 0.4 || thickness > bandRows * 2.2 || rim.end - rim.start < 0.1) continue;
    if (!below) return ray("nothing", null);
    return below.what === "outside" ? ray("picture-edge", null) : ray("end-of-shirt", rim.end);
  }
  const stop = solid.find((r, i) => i > 0 && r.what !== "fabric");
  if (!stop) return ray("nothing", null);
  if (stop.what === "outside" || solid.at(-1)?.what === "outside") return ray("picture-edge", stop.start);
  return ray(stop.what === "skin" ? "skin" : "no-band", stop.start);
}

/** Soft edges make short in-between runs. Give each half to its neighbors. */
function settle(runs: readonly Run[]): Run[] {
  const solid: Run[] = [];
  for (const run of runs) {
    const last = solid.at(-1);
    if (last && last.what === run.what) last.end = run.end;
    else if (run.end - run.start < 0.075 && run.what !== "outside") continue;
    else if (last) {
      const seam = (last.end + run.start) / 2;
      last.end = seam;
      solid.push({ ...run, start: seam });
    } else solid.push({ ...run });
  }
  return solid;
}
