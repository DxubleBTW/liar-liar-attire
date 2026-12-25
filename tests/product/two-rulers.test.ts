/**
 * Clothsy drew our second test shirt shorter on the body than the first one, on the same people. With it as the ruler,
 * every garment looked 8 to 26 percent too long. The pictures here are real try-ons, bought on December 24, 2026.
 */
import { readFileSync } from "node:fs";
import path from "node:path";
import { beforeAll, describe, expect, it } from "vitest";
import type { Finding } from "@/core/domain";
import type { Raster } from "@/core/image/raster";
import { readTestShirt } from "@/core/detector/read-shirt";
import { calibrate, type Calibration } from "@/core/product/calibrate";
import { readProduct } from "@/core/product/read-product";
import { createDesign } from "@/core/shirt/design";
import { drawingOf } from "@/server/garments";
import { decodeRaster } from "@/server/images/prepare";
import { ReplayIndexSchema } from "@/server/replay-pack";

const PACK = path.join("assets", "replay");
const index = ReplayIndexSchema.parse(JSON.parse(readFileSync(path.join(PACK, "index.json"), "utf8")));
const picture = (file: string): Promise<Raster> => decodeRaster(new Uint8Array(readFileSync(file)), 1536);

describe("two rulers for the same person", () => {
  const photos: Record<string, Raster> = {};
  let rulers: { first: Calibration; second: Calibration };
  let shortest: Calibration;

  const ruler = async (person: string, file: string, version: "1" | "2"): Promise<Calibration> => {
    const [image, design] = [await picture(file), createDesign("blocks", undefined, version)];
    return calibrate(image, design, readTestShirt(image, design, photos[person]))!;
  };
  beforeAll(async () => {
    for (const id of ["p1", "p3"]) photos[id] = await picture(path.join("assets", "people", `${id}.jpg`));
    const first = index.entries.find((e) => e.personId === "p3" && e.garment.kind === "test-shirt")!;
    rulers = { first: await ruler("p3", path.join(PACK, first.file), "1"), second: await ruler("p3", path.join("tests", "fixtures", "clothsy-shirt-2-p3.jpg"), "2") };
    shortest = await ruler("p1", path.join("tests", "fixtures", "clothsy-shirt-2-p1.jpg"), "2");
  }, 60_000);

  type Product = "harbor-stripe-tee" | "halfmoon-logo-tee" | "orchard-check-top";
  const findingsOf = async (id: Product, calibration: Calibration, person = "p3"): Promise<Finding[]> => {
    const entry = index.entries.find((e) => e.personId === person && e.garment.id === id)!;
    return readProduct({ image: await picture(path.join(PACK, entry.file)), before: photos[person]!, calibration }, drawingOf(entry.garment)).findings;
  };
  const lengthOf = async (id: Product, ruler: Calibration): Promise<Finding> => (await findingsOf(id, ruler)).find((f) => f.check === "length")!;

  it("does not call a garment too long when the ruler itself may be too short", async () => {
    const length = await lengthOf("harbor-stripe-tee", rulers.second);
    expect(length.outcome).toBe("unchecked");
    expect(length.because).toBe("On this person the test shirt came out 12 percent wider for its length than we drew it. The ruler may be off by that much, so we do not blame the garment.");
  }, 60_000);

  it("does not call a garment too short when the ruler itself may be too long", async () => {
    const length = await lengthOf("harbor-stripe-tee", rulers.first);
    expect(length.outcome).toBe("unchecked");
    expect(length.because).toBe("On this person the test shirt came out 9 percent narrower for its length than we drew it. The ruler may be off by that much, so we do not blame the garment.");
  }, 60_000);

  it("still looks for the stripes and the trousers where the hem was drawn", async () => {
    for (const ruler of [rulers.first, rulers.second]) {
      const changed = (await findingsOf("harbor-stripe-tee", ruler)).filter((f) => f.outcome === "changed").map((f) => f.headline);
      expect(changed).toEqual(["The neckband came out blue."]);
    }
  }, 60_000);

  it("does not say the emblem moved when the whole print came along with a longer shirt", async () => {
    const emblem = (await findingsOf("halfmoon-logo-tee", rulers.second)).find((f) => f.check === "logo")!;
    expect(emblem.headline).not.toBe("The emblem moved.");
  }, 60_000);

  it("still checks what it can when the ruler is far too short", async () => {
    const said = async (id: Product, outcome: Finding["outcome"]): Promise<string[]> =>
      (await findingsOf(id, shortest, "p1")).filter((f) => f.outcome === outcome).map((f) => f.check);
    expect(await said("harbor-stripe-tee", "changed")).toEqual([]);
    expect(await said("harbor-stripe-tee", "ok")).toEqual(expect.arrayContaining(["place", "color", "print", "outfit"]));
    expect(await said("halfmoon-logo-tee", "changed")).toEqual([]);
    expect(await said("orchard-check-top", "changed")).toEqual(["color"]);
  }, 60_000);

  it("names only the part of a change that the ruler cannot explain", async () => {
    const length = await lengthOf("orchard-check-top", rulers.second);
    expect(length).toMatchObject({ outcome: "changed", severity: "minor" });
    expect(length.headline).toBe("The preview shows it at least 12 percent longer than it is.");
  }, 60_000);
});
