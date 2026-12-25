import { describe, expect, it } from "vitest";
import type { ProductId } from "@/catalog/types";
import { type Harmless } from "@/sim/changes";
import { person, read, changed, calm } from "./dressed";

describe("an honest product try-on", () => {
  it.each<ProductId>(["harbor-stripe-tee", "halfmoon-logo-tee", "orchard-check-top", "fern-print-top", "everyday-ochre-tee", "boxy-block-tee"])("raises no alarm on %s", (id) => {
    expect(changed(read(calm, id))).toEqual([]);
  });
  it.each<[string, Partial<Harmless>]>([["warm light and folds", { warmth: 0.8, folds: 0.6 }], ["cool dim light", { warmth: -0.8, exposure: 0.8, gradient: 0.5 }], ["soft focus", { blur: 1.6 }]])("is not fooled by %s", (_name, harmless) => {
    const p = person(2, harmless);
    for (const id of ["harbor-stripe-tee", "halfmoon-logo-tee"] as const) expect(changed(read(p, id))).toEqual([]);
  });
  it("only lists an emblem check for a product that has an emblem", () => {
    expect(read(calm, "halfmoon-logo-tee").findings.map((f) => f.check)).toContain("logo");
    expect(read(calm, "everyday-ochre-tee").findings.map((f) => f.check)).not.toContain("logo");
  });
});
