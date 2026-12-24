import sharp from "sharp";
import { describe, expect, it } from "vitest";
import { productRaster } from "@/catalog/products";
import type { GarmentRef } from "@/core/domain";
import type { TryOnRequest } from "@/server/contracts";
import { createSimulatedProvider, type SimulationPlan } from "@/server/providers/simulated";
import { CALM, SIMULATOR_VERSION, type Lie } from "@/sim/changes";
import { getMannequin } from "@/sim/people";
import { renderGarmentTryOn } from "@/sim/render";
import { SAMPLE_PNG } from "../../support/clothsy-simulator";
import { failureOf, makeRequest, successOf } from "./live-harness";

const NARROW: Lie = { kind: "narrow", factor: 0.85 };
const providerWith = (plan: Partial<SimulationPlan> = {}) =>
  createSimulatedProvider({ plan: () => ({ lies: [], harmless: CALM, seed: 3, ...plan }) });
const ask = (garment: GarmentRef, change: Partial<TryOnRequest> = {}): TryOnRequest => makeRequest({ personId: "m2", garment, ...change });

const SHIRT: GarmentRef = { kind: "test-shirt", id: "blocks" };
const PRODUCT: GarmentRef = { kind: "product", id: "halfmoon-logo-tee" };

describe("simulated provider", () => {
  it.each([SHIRT, { kind: "control", id: "plain" } as const, PRODUCT])("draws a JPEG with a simulated source for %o", async (garment) => {
    const provider = providerWith();
    expect(provider.mode).toBe("simulated");
    const outcome = successOf(await provider.start(ask(garment)));
    expect(outcome.mime).toBe("image/jpeg");
    expect(outcome.source).toEqual({ mode: "simulated", simulatorVersion: SIMULATOR_VERSION, seed: 3 });
    expect(outcome.latencyMs).toBeGreaterThan(0);
    const meta = await sharp(outcome.bytes).metadata();
    expect([meta.format, meta.width, meta.height]).toEqual(["jpeg", 768, 1152]);
  });

  it("gives the same bytes for the same request, and different bytes for another seed or lie", async () => {
    const a = successOf(await providerWith().start(ask(SHIRT)));
    const b = successOf(await providerWith().start(ask(SHIRT)));
    expect(Buffer.from(b.bytes).equals(Buffer.from(a.bytes))).toBe(true);
    const seeded = successOf(await providerWith({ seed: 4 }).start(ask(SHIRT)));
    const lied = successOf(await providerWith({ lies: [NARROW] }).start(ask(SHIRT)));
    expect(Buffer.from(seeded.bytes).equals(Buffer.from(a.bytes))).toBe(false);
    expect(Buffer.from(lied.bytes).equals(Buffer.from(a.bytes))).toBe(false);
  });

  it("ignores the person photo bytes", async () => {
    const a = successOf(await providerWith().start(ask(SHIRT)));
    const person = { bytes: SAMPLE_PNG, mime: "image/png", hash: "e".repeat(64) } as const;
    const b = successOf(await providerWith().start(ask(SHIRT, { person })));
    expect(Buffer.from(b.bytes).equals(Buffer.from(a.bytes))).toBe(true);
  });

  it("dresses a control in the plain design", async () => {
    const control = successOf(await providerWith().start(ask({ kind: "control", id: "anything" })));
    const plain = successOf(await providerWith().start(ask({ kind: "test-shirt", id: "plain" })));
    expect(Buffer.from(control.bytes).equals(Buffer.from(plain.bytes))).toBe(true);
  });

  it("draws a product at scale 0.5 and encodes at the plan's JPEG quality", async () => {
    const harmless = { ...CALM, jpegQuality: 60 };
    const outcome = successOf(await providerWith({ harmless }).start(ask(PRODUCT)));
    const drawn = renderGarmentTryOn(getMannequin("m2"), { raster: productRaster(PRODUCT.id, 0.5), scale: 0.5 }, { lies: [], harmless, seed: 3 });
    const { width, height, data } = drawn.image;
    const expected = await sharp(Buffer.from(data.buffer, data.byteOffset, data.byteLength), { raw: { width, height, channels: 4 } })
      .removeAlpha()
      .jpeg({ quality: 60 })
      .toBuffer();
    expect(Buffer.from(outcome.bytes).equals(expected)).toBe(true);
  });

  it("fails plainly for an unknown mannequin or garment, and check() has nothing to check", async () => {
    const provider = providerWith();
    expect(failureOf(await provider.start(ask(SHIRT, { personId: "someone" })))).toMatchObject({ kind: "failed", creditSpent: false });
    expect(failureOf(await provider.start(ask({ kind: "product", id: "no-such-tee" })))).toMatchObject({ kind: "failed" });
    expect(failureOf(await provider.start(ask({ kind: "test-shirt", id: "zigzag" })))).toMatchObject({ kind: "failed" });
    expect(failureOf(await provider.check("x"))).toMatchObject({ kind: "failed", creditSpent: false });
  });
});
