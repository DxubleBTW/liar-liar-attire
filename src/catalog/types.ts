import type { Rect } from "@/core/shirt/design";

export type ProductId =
  | "harbor-stripe-tee"
  | "halfmoon-logo-tee"
  | "orchard-check-top"
  | "fern-print-top"
  | "everyday-ochre-tee"
  | "boxy-block-tee";

/** A sample garment from Halfmoon Supply, a made-up shop. Drawn from code: no photos, fonts or real brands. */
export interface CatalogProduct {
  readonly id: ProductId;
  readonly name: string;
  /** Describes the drawing to people who cannot see it. */
  readonly title: string;
  /** Sent to the try-on API, which reads it to learn what kind of garment this is. Short and plain, like a shop's product name. */
  readonly tryOnTitle: string;
  /** Shop price, like "$42". */
  readonly price: string;
  /** One short sentence for the shop card. */
  readonly blurb: string;
  /** Lowest point of the garment, in garment units (see CANVAS). */
  readonly hemY: number;
  /** Box around the printed emblem, in garment units, or null when there is none. */
  readonly logo: Rect | null;
  /** Number of printed stripes, or null when the garment is not striped. */
  readonly stripes: number | null;
  /** Main fabric color, hex. */
  readonly baseColor: string;
}
