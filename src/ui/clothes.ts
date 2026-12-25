/**
 * The three fibs on clothes that the first page shows. Each one turned up in real AI try-ons we tested. These shirts
 * are simulated. `npm run build:clothes` draws every pair: the shop's photo, and the same photo with the fib.
 */
export interface FibbedGarment {
  id: "neckband" | "emblem" | "stripes";
  product: string;
  hanger: 1 | 2 | 3;
  /** Where the fib is, as a share of the picture. The stripes are wrong everywhere. */
  spot: readonly [x: number, y: number] | null;
}
export const FIBBED: readonly FibbedGarment[] = [
  { id: "neckband", product: "harbor-stripe-tee", hanger: 2, spot: [0.5, 0.2] },
  { id: "emblem", product: "halfmoon-logo-tee", hanger: 3, spot: [0.53, 0.42] },
  { id: "stripes", product: "harbor-stripe-tee", hanger: 1, spot: null },
];
export const fibbedUrl = (id: FibbedGarment["id"], fib: boolean): string => `/clothes/${id}${fib ? "-fib" : ""}.webp`;
