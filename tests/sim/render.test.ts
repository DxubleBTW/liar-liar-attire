import { describe, expect, it } from "vitest";
import { getProduct, productRaster } from "@/catalog/products";
import { colorDistance, hexToRgb, rgbToOklab, type Oklab } from "@/core/image/color";
import { median, type Raster } from "@/core/image/raster";
import { COLOR_KEYS, COLOR_LAB, createDesign, type DesignId, type InkColor } from "@/core/shirt/design";
import { CALM, type Harmless, type Lie } from "@/sim/changes";
import { eraseLogo, type FlatGarment } from "@/sim/garments";
import { MANNEQUINS } from "../drawn/people";
import { renderGarmentTryOn, renderPerson, renderShirtTryOn, type SimulatedTryOn, type TrueMark } from "../drawn/render";

const design = createDesign("blocks");
const render = (lies: readonly Lie[] = [], harmless: Partial<Harmless> = {}, who = 0, seed = 1): SimulatedTryOn =>
  renderShirtTryOn(MANNEQUINS[who]!, design, { lies, harmless: { ...CALM, ...harmless }, seed });

let honestPicture: SimulatedTryOn | undefined;
const honest = (): SimulatedTryOn => (honestPicture ??= render());

function differingBytes(a: Raster, b: Raster): number {
  if (a.width !== b.width || a.height !== b.height) return Infinity;
  let n = 0;
  for (let i = 0; i < a.data.length; i++) if (a.data[i] !== b.data[i]) n++;
  return n;
}
const byId = (tryOn: SimulatedTryOn, id: string): TrueMark => {
  const found = tryOn.marks.find((m) => m.id === id);
  if (!found) throw new Error(`No mark ${id}`);
  return found;
};
const rowOf = (id: string): number => design.marks.find((m) => m.id === id)!.row;

/** One sample of every lie, keyed by kind, so a new kind fails to compile until it is listed here. */
const LIES: { [K in Lie["kind"]]: Extract<Lie, { kind: K }> } = {
  "short-hem": { kind: "short-hem", rows: 1.4 },
  squashed: { kind: "squashed", factor: 0.85 },
  narrow: { kind: "narrow", factor: 0.85 },
  "color-shift": { kind: "color-shift", colors: "all", hue: 24, chroma: 0.8, light: 0 },
  "blank-row": { kind: "blank-row", row: 3 },
  "closed-up-row": { kind: "closed-up-row", row: 2 },
  "missing-marks": { kind: "missing-marks", ids: ["R2C2", "R6C3"] },
  "joined-marks": { kind: "joined-marks", a: "R3C2", b: "R3C3" },
  "swapped-marks": { kind: "swapped-marks", a: "R2C1", b: "R5C3" },
  "swapped-rows": { kind: "swapped-rows", a: 1, b: 4 },
  "repeated-row": { kind: "repeated-row", row: 2 },
  mirrored: { kind: "mirrored" },
  "warped-print": { kind: "warped-print", amount: 0.24, waves: 3 },
  "lost-logo": { kind: "lost-logo" },
};
/** The test shirt has no logo, so lost-logo is checked on a product below. */
const SHIRT_LIES = Object.values(LIES).filter((lie) => lie.kind !== "lost-logo");

describe("simulated try-on", () => {
  it("draws byte-identical pictures for the same seed", () => {
    const options = { folds: 0.6, noise: 4, gradient: 0.3 };
    const a = render([], options, 2, 7);
    const b = render([], options, 2, 7);
    expect(differingBytes(a.image, b.image)).toBe(0);
    expect(b.marks).toEqual(a.marks);
    expect(differingBytes(render([], options, 2, 8).image, a.image)).toBeGreaterThan(0);
    expect(differingBytes(renderPerson(MANNEQUINS[1]!, CALM, 3), renderPerson(MANNEQUINS[1]!, CALM, 3))).toBe(0);
  });

  it.each(SHIRT_LIES.map((lie): [string, Lie] => [lie.kind, lie]))("changes the picture for %s", (_kind, lie) => {
    expect(differingBytes(render([lie]).image, honest().image)).toBeGreaterThan(0);
  });

  describe("lost-logo on a garment with a logo", () => {
    const product = getProduct("halfmoon-logo-tee");
    const raster = productRaster(product.id, 0.5);
    const logo = { rect: product.logo!, fabric: product.baseColor };
    const garment: FlatGarment = { raster, scale: 0.5, logo };

    it("changes the picture", () => {
      const plain = renderGarmentTryOn(MANNEQUINS[0]!, garment);
      const lied = renderGarmentTryOn(MANNEQUINS[0]!, garment, { lies: [LIES["lost-logo"]] });
      expect(differingBytes(lied.image, plain.image)).toBeGreaterThan(0);
    });

    it("paints every opaque pixel in the logo box with the fabric and leaves the rest alone", () => {
      const erased = eraseLogo(garment, [LIES["lost-logo"]]).raster;
      const fabric = hexToRgb(product.baseColor);
      const [x0, y0] = [Math.floor(logo.rect.x * 0.5), Math.floor(logo.rect.y * 0.5)];
      const [x1, y1] = [Math.ceil((logo.rect.x + logo.rect.w) * 0.5), Math.ceil((logo.rect.y + logo.rect.h) * 0.5)];
      let inside = 0;
      let outsideChanged = 0;
      for (let y = 0; y < raster.height; y++) {
        for (let x = 0; x < raster.width; x++) {
          const p = (y * raster.width + x) * 4;
          const before = Array.from(raster.data.subarray(p, p + 4));
          const after = Array.from(erased.data.subarray(p, p + 4));
          if (x >= x0 && x < x1 && y >= y0 && y < y1 && before[3]! > 0) {
            inside++;
            expect(after).toEqual([...fabric, before[3]]);
          } else if (after.some((v, i) => v !== before[i])) outsideChanged++;
        }
      }
      expect(inside).toBeGreaterThan(0);
      expect(outsideChanged).toBe(0);
    });

    it("leaves garments without a logo exactly as they were", () => {
      const bare: FlatGarment = { raster, scale: 0.5 };
      expect(eraseLogo(bare, [LIES["lost-logo"]])).toBe(bare);
      const plain = renderGarmentTryOn(MANNEQUINS[0]!, bare);
      const lied = renderGarmentTryOn(MANNEQUINS[0]!, bare, { lies: [LIES["lost-logo"]] });
      expect(differingBytes(lied.image, plain.image)).toBe(0);
    });
  });

  it("reports shown: null for a blank row and only that row", () => {
    const tryOn = render([LIES["blank-row"]]);
    for (const mark of design.marks) {
      const shown = byId(tryOn, mark.id).shown;
      expect({ id: mark.id, shown }).toEqual({ id: mark.id, shown: mark.row === LIES["blank-row"].row ? null : mark.color });
    }
  });

  it("reports each other's id in looksLike for swapped marks", () => {
    const { a, b } = LIES["swapped-marks"];
    const tryOn = render([LIES["swapped-marks"]]);
    const color = (id: string): InkColor => design.marks.find((m) => m.id === id)!.color;
    expect(byId(tryOn, a)).toMatchObject({ looksLike: b, shown: color(b) });
    expect(byId(tryOn, b)).toMatchObject({ looksLike: a, shown: color(a) });
    for (const mark of tryOn.marks.filter((m) => m.id !== a && m.id !== b)) expect(mark.looksLike).toBe(mark.id);
  });

  it("puts the last rows nowhere in the picture when the hem is short", () => {
    for (const who of [0, 1]) {
      const short = render([{ kind: "short-hem", rows: 2.5 }], {}, who);
      for (const mark of short.marks) {
        const row = rowOf(mark.id);
        if (row >= design.rows - 2) expect(mark).toMatchObject({ at: null, visible: false });
        if (row < design.rows - 3) expect({ id: mark.id, placed: mark.at !== null }).toEqual({ id: mark.id, placed: true });
      }
    }
    expect(honest().marks.every((m) => m.at !== null && m.visible)).toBe(true);
  });

  it("marks squares behind a covering arm as not visible", () => {
    const covered = render([], { arm: "waist" }).marks.filter((m) => m.at !== null && !m.visible);
    expect(covered.length).toBeGreaterThan(0);
    expect(honest().marks.filter((m) => !m.visible)).toEqual([]);
  });

  it("shortens the picture when the bottom is cropped", () => {
    const share = 0.55;
    const cropped = render([], { cropBottom: share });
    expect(cropped.image.width).toBe(honest().image.width);
    expect(cropped.image.height).toBe(Math.round(honest().image.height * (1 - share)));
    expect(cropped.image.data.length).toBe(cropped.image.width * cropped.image.height * 4);
    for (const mark of cropped.marks) if (mark.at && mark.at.y >= cropped.image.height) expect(mark.visible).toBe(false);
    expect(cropped.marks.some((m) => m.at !== null && !m.visible)).toBe(true);
  });
});

describe("an honest simulated try-on", () => {
  const CHECKED_DESIGNS: readonly DesignId[] = ["blocks", "grid"];
  function sampleLab(image: Raster, x: number, y: number): Oklab {
    const sum = [0, 0, 0];
    for (let dy = -1; dy <= 1; dy++) {
      for (let dx = -1; dx <= 1; dx++) {
        const p = (Math.round(y + dy) * image.width + Math.round(x + dx)) * 4;
        for (let c = 0; c < 3; c++) sum[c]! += image.data[p + c]! / 9;
      }
    }
    return rgbToOklab(sum[0]!, sum[1]!, sum[2]!);
  }
  const nearestInk = (lab: Oklab): InkColor =>
    COLOR_KEYS.reduce((best, k) => (colorDistance(lab, COLOR_LAB[k]) < colorDistance(lab, COLOR_LAB[best]) ? k : best));

  it.each(MANNEQUINS.map((m, i): [string, number] => [m.label, i]))("shows each visible mark in its own ink on %s", (label, who) => {
    for (const id of CHECKED_DESIGNS) {
      const shirt = createDesign(id);
      const tryOn = renderShirtTryOn(MANNEQUINS[who]!, shirt, { seed: who + 1 });
      const at = new Map(tryOn.marks.map((m) => [m.id, m.at]));
      // Picture pixels per garment unit, from the spacing of vertically neighboring marks.
      const steps = shirt.marks.flatMap((mark) => {
        const below = shirt.marks.find((o) => o.col === mark.col && o.row === mark.row + 1);
        const a = at.get(mark.id);
        const b = below ? at.get(below.id) : null;
        return a && b ? [(b.y - a.y) / shirt.pitchY] : [];
      });
      const scale = median(steps);
      let visible = 0;
      let right = 0;
      for (const mark of shirt.marks) {
        const seen = byId(tryOn, mark.id);
        if (!seen.visible || !seen.at) continue;
        visible++;
        // Above the numeral, in the color ring: 35 percent of the square's height from its center.
        if (nearestInk(sampleLab(tryOn.image, seen.at.x, seen.at.y - mark.rect.h * 0.35 * scale)) === mark.color) right++;
      }
      expect(visible, `${label} ${id}: visible marks`).toBeGreaterThanOrEqual(shirt.marks.length * 0.8);
      expect(right / visible, `${label} ${id}: share of marks in their own ink`).toBeGreaterThanOrEqual(0.95);
    }
  });
});
