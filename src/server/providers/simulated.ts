/**
 * Try-ons made by our own known-lie simulator. It prints the garment onto the sample photo of request.personId, with the
 * lies the plan asks for. Free and repeatable.
 */
import { PRODUCTS, productCloth } from "@/catalog/products";
import { createDesign, type DesignId } from "@/core/shirt/design";
import type { TryOnProgress, TryOnProvider, TryOnRequest } from "@/server/contracts";
import { encodeJpeg } from "@/server/images/encode";
import { breathe } from "@/server/platform";
import { sceneOf } from "@/server/scenes";
import { SIMULATOR_VERSION, type Harmless, type Lie } from "@/sim/changes";
import { wearGarment, wearShirt, type Scene, type SimulatedTryOn } from "@/sim/wear";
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
const NO_PERSON = fail("The simulator has no photo of this person to dress.");
const NO_GARMENT = fail("The simulator does not know this garment.");
const NOTHING_TO_CHECK = fail("Simulated try-ons finish at once, so there is nothing to check.");

function draw(scene: Scene, request: TryOnRequest, plan: SimulationPlan): SimulatedTryOn | null {
  const { kind, id } = request.garment;
  const style = { lies: plan.lies, harmless: plan.harmless, seed: plan.seed };
  if (kind === "control") return wearShirt(scene, createDesign("plain"), style);
  if (kind === "test-shirt") return isDesignId(id) ? wearShirt(scene, createDesign(id), style) : null;
  const product = PRODUCTS.find((p) => p.id === id);
  if (!product) return null;
  const logo = product.logo ? { logo: { rect: product.logo, fabric: product.baseColor } } : {};
  return wearGarment(scene, { raster: productCloth(id, PRODUCT_SCALE), scale: PRODUCT_SCALE, ...logo }, style);
}

export function createSimulatedProvider(options: SimulatedProviderOptions): TryOnProvider {
  async function start(request: TryOnRequest): Promise<TryOnProgress> {
    const scene = await sceneOf(request.personId);
    if (!scene) return failed(NO_PERSON, false);
    const plan = options.plan(request);
    const began = performance.now();
    const drawn = draw(scene, request, plan);
    await breathe();
    // Only the drawing is timed; JPEG encoding is ours, not part of the simulated try-on.
    const latencyMs = performance.now() - began;
    if (!drawn) return failed(NO_GARMENT, false);
    const bytes = await encodeJpeg(drawn.image, plan.harmless.jpegQuality);
    const source = { mode: "simulated", simulatorVersion: SIMULATOR_VERSION, seed: plan.seed } as const;
    return finished({ status: "success", bytes, mime: "image/jpeg", source, latencyMs });
  }

  return { mode: "simulated", start, check: async () => failed(NOTHING_TO_CHECK, false) };
}
