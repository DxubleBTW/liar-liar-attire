/** Saved blind-test runs, first tries included. Written by eval/keep.ts. */
import { z } from "zod";
import productsFirst from "../../eval/results/products-first-set-b.json";
import productsFilm from "../../eval/results/products-film.json";
import productsNow from "../../eval/results/products-now.json";
import shirtsFirstA from "../../eval/results/shirts-first-set-a.json";
import shirtsFirstB from "../../eval/results/shirts-first-set-b.json";
import shirtsNow from "../../eval/results/shirts-now.json";

const RateSchema = z.object({ rate: z.number(), low: z.number(), high: z.number(), hits: z.number(), of: z.number() });
export type Rate = z.infer<typeof RateSchema>;
const RunSchema = z.object({
  name: z.string(), stage: z.enum(["first", "film", "now"]), commit: z.string(), ranOn: z.string(), note: z.string(),
  summary: z.object({
    kind: z.enum(["shirts", "products"]), seed: z.number(), thresholds: z.string(), pictures: z.number(), scenes: z.number(),
    fibs: z.object({ caught: RateSchema, byHand: RateSchema, wronglyPassed: RateSchema }),
    honest: z.object({ falseAlarm: RateSchema, byHand: RateSchema, passed: RateSchema }),
    checks: z.array(z.object({ check: z.string(), caught: RateSchema, missed: RateSchema, falseAlarm: RateSchema, couldNotCheck: RateSchema })),
    medianMs: z.number(),
  }),
});
export type Run = z.infer<typeof RunSchema>;
export const RUNS: readonly Run[] = [shirtsFirstA, shirtsFirstB, productsFirst, productsFilm, shirtsNow, productsNow].map((r) => RunSchema.parse(r));
export const percent = (r: Rate): string => `${Math.round(r.rate * 100)}%`;
