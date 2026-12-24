import { describe, expect, it } from "vitest";
import { PRODUCT_CHECKS, type Decision, type Reading } from "@/core/domain";
import { decide } from "@/core/verdict";
import { finding, product, reading, shirt, type ProductCheck, type ShirtCheck, type State } from "./make";

/** Written out here on purpose, so a change in src/core/verdict.ts has to be made twice. */
const SPEAKS_FOR: Record<ProductCheck, ShirtCheck[]> = { place: ["place"], color: ["color"], length: ["hem"], silhouette: ["width"], print: ["marks", "order", "print"], logo: ["marks", "numbers"], outfit: [] };
/** What the garment itself looks like. Being worn at all, and the trousers below it, are other questions. */
const GARMENT_CHECKS = PRODUCT_CHECKS.filter((c) => c !== "outfit" && c !== "place");
const WORD: Record<ProductCheck, string> = { place: "way it is worn", color: "color", length: "length", silhouette: "outline", print: "print", logo: "emblem", outfit: "rest of the outfit" };
const CAPTION: Record<ProductCheck, string> = {
  place: "AI preview. The way it is worn may differ from the real garment.",
  color: "AI preview. The color may look different in person.",
  length: "AI preview. The length may differ from the real garment.",
  silhouette: "AI preview. The shape may differ from the real garment.",
  print: "AI preview. The print may differ from the real garment.",
  logo: "AI preview. The emblem may look different in person.",
  outfit: "AI preview. Only the top is the real product. Other clothes may look different.",
};
const NEXT_COLOR = "Compare it with the product photo. If the color is off, keep showing the photo.";
const NEXT_LOGO = "Zoom in on the emblem. If it is wrong or gone, keep showing the product photo.";
const UNSTABLE = "Another try of the same pair did not show this, so the result is not stable.";

const one = (r: Reading, s: Reading | null = null): Decision => decide({ product: [r], shirt: s });
/** A shirt where only the given checks are "ok" and every other one changed. */
const shirtWithOnly = (ok: readonly ShirtCheck[]): Reading => shirt(Object.fromEntries((["marks", "order", "hem", "width", "print", "color", "numbers", "place"] as const).map((c) => [c, ok.includes(c) ? "ok" : "major"])));

describe("safe to show", () => {
  it("is the verdict when every product check is ok, with no caption", () => {
    expect(one(product())).toEqual({
      verdict: "safe", reason: "The color, length, outline, print and emblem match the real product.",
      nextStep: "Show it. We will tell you if a recheck finds a change.", shopperCaption: null,
    });
  });

  it.each(PRODUCT_CHECKS)("is never given when %s could not be checked, even with a perfect shirt", (check) => {
    expect(one(product({ [check]: "unchecked" }), shirt()).verdict).toBe("warn");
    expect(one(product({ [check]: "unchecked" }), null).verdict).toBe(check === "outfit" ? "warn" : "check");
  });
});

describe("a check we could not do", () => {
  it.each(GARMENT_CHECKS)("becomes a warning when the shirt checks for %s on this person were good", (check) => {
    expect(one(product({ [check]: "unchecked" }), shirtWithOnly(SPEAKS_FOR[check]))).toEqual({
      verdict: "warn",
      reason: `Everything we could check is right. We could not check the ${WORD[check]} here, but the test shirt kept it on this person.`,
      nextStep: "Show the preview with the caption, or look at it once yourself.",
      shopperCaption: CAPTION[check],
    });
  });

  const spoiled = PRODUCT_CHECKS.flatMap((check) => SPEAKS_FOR[check].flatMap((needed) => (["minor", "major", "unchecked", null] as const).map((state) => [check, needed, state] as const)));
  it.each(spoiled)("needs a hand check when %s is unchecked and the shirt's %s is %s", (check, needed, state) => {
    const d = one(product({ [check]: "unchecked" }), shirt({ [needed]: state }));
    expect(d).toEqual({ verdict: "check", reason: `We could not check the ${WORD[check]}. Because of the ${check}.`, nextStep: expect.any(String), shopperCaption: null });
  });

  it("needs a hand check without a shirt, and names every open gap", () => {
    expect(one(product({ length: "unchecked", logo: "unchecked" }), null).reason).toBe("We could not check the length and emblem. Because of the length.");
  });

  it("is not rescued by a shirt that only covers another check", () => {
    expect(one(product({ length: "unchecked" }), shirtWithOnly(["color", "width", "marks", "order", "print", "numbers"])).verdict).toBe("check");
  });
});

describe("a change", () => {
  it("that is major needs a hand check whatever else passed", () => {
    expect(one(product({ color: "major" }), shirt())).toEqual({ verdict: "check", reason: "The color changed a lot.", nextStep: NEXT_COLOR, shopperCaption: null });
    // Major beats a minor change and a gap the shirt speaks for.
    expect(one(product({ color: "major", length: "minor", print: "unchecked" }), shirt()).verdict).toBe("check");
  });

  it.each(PRODUCT_CHECKS)("to %s that is minor is a warning with the matching caption", (check) => {
    expect(one(product({ [check]: "minor" }))).toEqual({
      verdict: "warn", reason: `The ${check} changed a little.`, nextStep: "Show the preview with the caption, or swap in the product photo.", shopperCaption: CAPTION[check],
    });
  });

  it("to the other clothes that we could not see is a warning, not a hand check", () => {
    const d = decide({ product: [product({ outfit: "unchecked" })], shirt: null });
    expect(d).toMatchObject({ verdict: "warn", reason: "Everything we could check is right. We could not compare the other clothes with the original photo.", shopperCaption: CAPTION.outfit });
    // Results saved before this check existed have nothing about it.
    expect(decide({ product: [product({ outfit: null })], shirt: null, expect: PRODUCT_CHECKS })).toEqual(d);
  });

  it("is never made up from trousers alone, or from a top that is merely worn", () => {
    const unseen = product({ color: "unchecked", length: "unchecked", silhouette: "unchecked", print: "unchecked", logo: "unchecked" });
    expect(one(unseen).verdict).toBe("check");
    expect(one(unseen).reason).toBe("We could not check anything on this preview. Because of the color.");
    // Not even when the top is worn and the test shirt was perfect.
    expect(one(unseen, shirt()).verdict).toBe("check");
  });

  it("to the other clothes warns, but never hides a change to the garment itself", () => {
    const outfit = finding("outfit", "minor", { measured: 90, tolerance: 8, unit: "percent" });
    const length = finding("length", "minor", { measured: 7, tolerance: 6, unit: "percent" });
    expect(one(product({ outfit: "minor" }))).toMatchObject({ verdict: "warn", reason: "The outfit changed a little.", shopperCaption: CAPTION.outfit });
    expect(one(reading([outfit, length])).shopperCaption).toBe(CAPTION.length);
  });

  it("that left the old top on leads, whatever else was measured", () => {
    const worn = finding("place", "major", { measured: 71, tolerance: 45, unit: "percent", headline: "The top was not put on." });
    const color = finding("color", "major", { measured: 40, tolerance: 4, unit: "delta-e" });
    expect(one(reading([color, worn]), shirt())).toMatchObject({ verdict: "check", reason: "The top was not put on. The color changed too.", shopperCaption: null });
  });

  it("that is minor still leads when a gap is spoken for", () => {
    expect(one(product({ length: "unchecked", print: "minor" }), shirt()).shopperCaption).toBe(CAPTION.print);
  });

  it("that is minor does not hide an open gap", () => {
    expect(one(product({ length: "unchecked", print: "minor" }), null).verdict).toBe("check");
  });

  it("names both checks when two are major, the bigger one first", () => {
    const color = (measured: number) => finding("color", "major", { measured, tolerance: 4, headline: "The teal came out darker." });
    const logo = (measured: number) => finding("logo", "major", { measured, tolerance: 0.8, headline: "The emblem is gone." });
    // Color 20/4 = 5 times over, emblem (1 - 0.2) / 0.2 = 4 times over.
    expect(one(reading([color(20), logo(0.2)]))).toMatchObject({ verdict: "check", reason: "The teal came out darker. The emblem changed too.", nextStep: NEXT_COLOR });
    // Color 8/4 = 2 times over, emblem 1 / 0.2 = 5 times over.
    expect(one(reading([color(8), logo(0)]))).toMatchObject({ verdict: "check", reason: "The emblem is gone. The color changed too.", nextStep: NEXT_LOGO });
  });

  it("names three major checks in a list, and a repeat of the same check only once", () => {
    expect(one(product({ color: "major", length: "major", logo: "major" })).reason).toBe("The color changed a lot. The length and emblem changed too.");
    expect(decide({ product: [product({ color: "major" }), product({ color: "major" })], shirt: null }).reason).toBe("The color changed a lot.");
  });
});

describe("repeats", () => {
  it("that disagree say the result is not stable", () => {
    expect(decide({ product: [product({ color: "minor" }), product()], shirt: null })).toMatchObject({ verdict: "warn", reason: `The color changed a little. ${UNSTABLE}` });
  });

  it("that agree do not", () => {
    expect(decide({ product: [product({ color: "minor" }), product({ color: "minor" })], shirt: null }).reason).toBe("The color changed a little.");
  });

  it("blames instability only on the check that flipped", () => {
    const color = finding("color", "minor", { measured: 8, tolerance: 4, headline: "The color changed a little." });
    const d = decide({ product: [reading([color, finding("length", "minor")]), reading([color, finding("length", "ok")])], shirt: null });
    expect(d.reason).not.toBe(`The color changed a little. ${UNSTABLE}`);
  });
});

describe("no preview", () => {
  it.each<[string, Reading[]]>([["no readings", []], ["readings without findings", [reading([]), reading([])]]])("needs a hand check with %s", (_name, readings) => {
    expect(decide({ product: readings, shirt: shirt() })).toEqual({ verdict: "check", reason: "There is no preview to judge.", nextStep: "Run this try-on again, or show the product photo.", shopperCaption: null });
  });
});

describe("every combination of the five checks on the garment", () => {
  const combos = <T>(states: readonly T[], n: number): T[][] => (n === 0 ? [[]] : combos(states, n - 1).flatMap((rest) => states.map((s) => [s, ...rest])));
  const build = (states: readonly State[]): Reading => product(Object.fromEntries(GARMENT_CHECKS.map((c, i) => [c, states[i]!])));

  it("gives safe exactly once over ok, major and unchecked with no shirt", () => {
    const all = combos<State>(["ok", "major", "unchecked"], 5);
    expect(all).toHaveLength(243);
    const safe = all.filter((states) => one(build(states), null).verdict === "safe");
    expect(safe).toEqual([["ok", "ok", "ok", "ok", "ok"]]);
  });

  it("follows the rules, and only a warning carries a caption", () => {
    const all = combos<State>(["ok", "minor", "major", "unchecked"], 5);
    let warned = 0;
    for (const states of all) {
      for (const s of [null, shirt()]) {
        const nothingSeen = states.every((x) => x === "unchecked");
        const expected = states.includes("major") || nothingSeen ? "check" : states.includes("unchecked") && !s ? "check" : states.some((x) => x !== "ok") ? "warn" : "safe";
        const d = one(build(states), s);
        expect([states, d.verdict]).toEqual([states, expected]);
        expect([states, d.shopperCaption === null]).toEqual([states, d.verdict !== "warn"]);
        if (d.verdict === "warn") {
          warned++;
          expect(Object.values(CAPTION)).toContain(d.shopperCaption);
        }
      }
    }
    // 2^5 - 1 with minor/ok and no shirt, plus every mix of ok, minor and unchecked but all-ok and all-unchecked with the shirt.
    expect(warned).toBe(31 + 241);
  });
});

describe("missing evidence across repeats", () => {
  const good = (): Reading => reading(PRODUCT_CHECKS.map((c) => finding(c, "ok")));
  it("does not let one good try hide an unreadable one", () => {
    const blind = reading(PRODUCT_CHECKS.map((c) => finding(c, "unchecked")));
    expect(decide({ product: [good(), blind], shirt: null }).verdict).toBe("check");
  });
  it("does not call a pair safe when a repeat never came back", () => {
    const d = decide({ product: [good()], shirt: null, tries: 2 });
    expect(d.verdict).toBe("check");
    expect(d.reason).toContain("Only 1 of 2 tries came back");
  });
  it("asks for a person when nothing on the preview could be checked, even with a perfect test shirt", () => {
    const blind = reading(PRODUCT_CHECKS.map((c) => finding(c, "unchecked")));
    expect(decide({ product: [blind], shirt: shirt() }).verdict).toBe("check");
  });
});
