/**
 * Try-ons drawn by our own known-lie simulator. The person photo bytes are ignored: the mannequin whose
 * id is request.personId wears the garment, with the lies the plan asks for. Free and repeatable.
 */
import sharp from "sharp";
import { PRODUCTS, productRaster } from "@/catalog/products";
import type { Raster } from "@/core/image/raster";
import { createDesign, type DesignId } from "@/core/shirt/design";
import type { TryOnProgress, TryOnProvider, TryOnRequest } from "@/server/contracts";
import { SIMULATOR_VERSION, type Harmless, type Lie } from "@/sim/changes";
import { MANNEQUINS, type Mannequin } from "@/sim/people";
import { renderGarmentTryOn, renderShirtTryOn, type SimulatedTryOn } from "@/sim/render";
import { failed, finished, type FailureText } from "./progress";

export interface SimulationPlan {
  lies: readonly Lie[];
  harmless: Harmless;
  seed: number;
}

export interface SimulatedProviderOptions {
  plan: (request: TryOnRequest) => SimulationPlan;
  /** Accepted to match the other providers. Not read: simulated try-ons finish at once. */
  now?: () => Date;
}

/** Product garments are drawn at half size, as src/catalog/products.ts expects. */
const PRODUCT_SCALE = 0.5;
const DESIGNS = { blocks: true, grid: true, stripes: true, plain: true } as const satisfies Record<DesignId, true>;
const isDesignId = (id: string): id is DesignId => Object.hasOwn(DESIGNS, id);

const fail = (message: string): FailureText => ({ kind: "failed", message, retryable: false });
const NO_MANNEQUIN = fail("There is no drawn mannequin for this person, so the simulator cannot dress one.");
const NO_GARMENT = fail("The simulator does not know this garment.");
const NOTHING_TO_CHECK = fail("Simulated try-ons finish at once, so there is nothing to check.");

function draw(m: Mannequin, request: TryOnRequest, plan: SimulationPlan): SimulatedTryOn | null {
  const { kind, id } = request.garment;
  const style = { lies: plan.lies, harmless: plan.harmless, seed: plan.seed };
  if (kind === "control") return renderShirtTryOn(m, createDesign("plain"), style);
  if (kind === "test-shirt") return isDesignId(id) ? renderShirtTryOn(m, createDesign(id), style) : null;
  const product = PRODUCTS.find((p) => p.id === id);
  if (!product) return null;
  const logo = product.logo ? { logo: { rect: product.logo, fabric: product.baseColor } } : {};
  return renderGarmentTryOn(m, { raster: productRaster(id, PRODUCT_SCALE), scale: PRODUCT_SCALE, ...logo }, style);
}

function encodeJpeg(image: Raster, quality: number): Promise<Buffer> {
  const pixels = Buffer.from(image.data.buffer, image.data.byteOffset, image.data.byteLength);
  return sharp(pixels, { raw: { width: image.width, height: image.height, channels: 4 } })
    .removeAlpha()
    .jpeg({ quality })
    .toBuffer();
}

export function createSimulatedProvider(options: SimulatedProviderOptions): TryOnProvider {
  async function start(request: TryOnRequest): Promise<TryOnProgress> {
    const mannequin = MANNEQUINS.find((m) => m.id === request.personId);
    if (!mannequin) return failed(NO_MANNEQUIN, false);
    const plan = options.plan(request);
    const began = performance.now();
    const drawn = draw(mannequin, request, plan);
    // Only the drawing is timed; JPEG encoding is ours, not part of the simulated try-on.
    const latencyMs = performance.now() - began;
    if (!drawn) return failed(NO_GARMENT, false);
    const bytes = new Uint8Array(await encodeJpeg(drawn.image, plan.harmless.jpegQuality));
    const source = { mode: "simulated", simulatorVersion: SIMULATOR_VERSION, seed: plan.seed } as const;
    return finished({ status: "success", bytes, mime: "image/jpeg", source, latencyMs });
  }

  return { mode: "simulated", start, check: async () => failed(NOTHING_TO_CHECK, false) };
}
