/**
 * Turns findings into one of three plain verdicts.
 *
 * Safe to show:         every check on the product itself passed.
 * Show with a warning:  a small change, or a gap that the test shirt on the same person speaks for.
 * Check by hand:        a big change, or a gap nothing speaks for.
 *
 * "Could not check" is never a pass. Good test-shirt evidence can turn a gap into a warning, never into "safe".
 * The rest of the outfit is not the product, so whatever happens there is worth a warning at most.
 */
import type { CheckId, Decision, Finding, Reading, Verdict } from "./domain";

/** Which test-shirt checks speak for which product check, on the same person. */
export const SPEAKS_FOR: Record<string, readonly CheckId[]> = {
  place: ["place"],
  color: ["color"],
  length: ["hem"],
  silhouette: ["width"],
  print: ["marks", "order", "print"],
  logo: ["marks", "numbers"],
};

/** The one check that looks around the garment, not at it. */
const AROUND: CheckId = "outfit";

const WORD: Record<string, string> = { place: "way it is worn", color: "color", length: "length", silhouette: "outline", print: "print", logo: "emblem", outfit: "rest of the outfit" };

const CAPTION: Record<string, string> = {
  place: "AI preview. The way it is worn may differ from the real garment.",
  color: "AI preview. The color may look different in person.",
  length: "AI preview. The length may differ from the real garment.",
  silhouette: "AI preview. The shape may differ from the real garment.",
  print: "AI preview. The print may differ from the real garment.",
  logo: "AI preview. The emblem may look different in person.",
  outfit: "AI preview. Only the top is the real product. Other clothes may look different.",
};

const NEXT: Record<string, string> = {
  place: "Do not show it. Run it again, or keep showing the product photo.",
  color: "Compare it with the product photo. If the color is off, keep showing the photo.",
  length: "Hold the preview next to the product photo and compare where the hem falls.",
  silhouette: "Compare the body with the original photo. If it was slimmed or widened, do not show it.",
  print: "Zoom in on the print and compare it with the product photo.",
  logo: "Zoom in on the emblem. If it is wrong or gone, keep showing the product photo.",
  outfit: "Compare the trousers and shoes with the original photo.",
};

const GAP_NEXT: Record<string, string> = {
  length: "Use a photo that shows the whole garment and run it again, or compare the hem yourself.",
  silhouette: "Use a photo with a wall that stands out from the clothes, or compare the body with the original photo.",
};

export interface Evidence {
  /** Readings of this product on this person: one per try, repeats included. */
  product: readonly Reading[];
  /** The test shirt on the same person. */
  shirt: Reading | null;
  /** How many tries were asked for. A try that failed is missing evidence, not good news. */
  tries?: number;
  /** The checks this product must have. One that is not in a reading counts as not done. */
  expect?: readonly CheckId[];
}

export type Gap = { finding: Finding; spokenFor: boolean };

const list = (words: readonly string[]): string => (words.length > 1 ? `${words.slice(0, -1).join(", ")} and ${words.at(-1)}` : (words[0] ?? ""));

export function decide({ product, shirt, tries: asked = product.length, expect = [] }: Evidence): Decision {
  const readings = product.filter((r) => r.findings.length > 0);
  if (readings.length === 0) {
    return { verdict: "check", reason: "There is no preview to judge.", nextStep: "Run this try-on again, or show the product photo.", shopperCaption: null };
  }
  const checks = [...new Set(readings.flatMap((r) => r.findings.map((f) => f.check)))];
  const tries = checks.map((check) => ({ check, found: readings.flatMap((r) => r.findings.filter((f) => f.check === check)) }));

  // What changed on the product itself always comes before what changed around it.
  // A top that was never put on comes first of all.
  const turn = (f: Finding): number => (f.check === "place" ? 0 : f.check === AROUND ? 2 : 1);
  const bySize = (a: Finding, b: Finding): number => turn(a) - turn(b) || excess(b) - excess(a);
  const major = tries.flatMap((t) => t.found.filter((f) => f.outcome === "changed" && f.severity === "major")).sort(bySize);
  if (major[0]) {
    const others = [...new Set(major.slice(1).filter((f) => f.check !== major[0]!.check).map((f) => WORD[f.check] ?? f.check))];
    return { verdict: "check", reason: others.length ? `${major[0].headline} The ${list(others)} changed too.` : major[0].headline, nextStep: NEXT[major[0].check] ?? "Compare it with the product photo.", shopperCaption: null };
  }

  // A top that is worn, or trousers that stayed the same, say nothing about the color, cut or print of the product.
  const seen = tries.filter((t) => t.check !== AROUND && t.check !== "place").flatMap((t) => t.found);
  if (seen.every((f) => f.outcome === "unchecked")) {
    const why = [...seen, ...readings.flatMap((r) => r.findings)].find((f) => f.outcome === "unchecked")?.because;
    return { verdict: "check", reason: ["We could not check anything on this preview.", why].filter(Boolean).join(" "), nextStep: "Look at the preview yourself, or show the product photo.", shopperCaption: null };
  }
  if (readings.length < asked) {
    return { verdict: "check", reason: `Only ${readings.length} of ${asked} tries came back, so we cannot say if the result is stable.`, nextStep: "Run the missing try again, or show the product photo.", shopperCaption: null };
  }

  const absent = expect.filter((check) => check !== AROUND && readings.some((r) => !r.findings.some((f) => f.check === check)));
  if (absent.length > 0) {
    return { verdict: "check", reason: `The saved result has nothing about the ${list(absent.map((c) => WORD[c] ?? c))}, so it was not checked.`, nextStep: "Run this try-on again, or show the product photo.", shopperCaption: null };
  }

  // One unreadable try is a gap, even when another try of the same pair looked fine.
  const gaps = tries.flatMap((t) => {
    const gap = t.found.find((f) => f.outcome === "unchecked");
    return gap ? [{ finding: gap, spokenFor: spokenFor(t.check, shirt) } satisfies Gap] : [];
  });
  const open = gaps.filter((g) => !g.spokenFor && g.finding.check !== AROUND);
  if (open[0]) {
    const words = list(open.map((g) => WORD[g.finding.check] ?? g.finding.check));
    return { verdict: "check", reason: `We could not check the ${words}. ${open[0].finding.because}`, nextStep: GAP_NEXT[open[0].finding.check] ?? NEXT[open[0].finding.check] ?? "Look at the preview yourself.", shopperCaption: null };
  }

  const minor = tries.flatMap((t) => t.found.filter((f) => f.outcome === "changed")).sort(bySize);
  if (minor[0]) {
    // Only the check we talk about counts here. Another check that flipped is no news about this one.
    const flips = tries.some((t) => t.check === minor[0]!.check && t.found.some((f) => f.outcome === "ok"));
    return {
      verdict: "warn", reason: flips ? `${minor[0].headline} Another try of the same pair did not show this, so the result is not stable.` : minor[0].headline,
      nextStep: "Show the preview with the caption, or swap in the product photo.", shopperCaption: CAPTION[minor[0].check] ?? "AI preview. Details may differ from the real garment.",
    };
  }
  const spoken = gaps.filter((g) => g.spokenFor).map((g) => g.finding.check);
  const outfitUnknown = gaps.some((g) => g.finding.check === AROUND) || (expect.includes(AROUND) && readings.some((r) => !r.findings.some((f) => f.check === AROUND)));
  if (spoken[0] || outfitUnknown) {
    const reason = ["Everything we could check is right."];
    if (spoken[0]) reason.push(`We could not check the ${list(spoken.map((c) => WORD[c] ?? c))} here, but the test shirt kept it on this person.`);
    if (outfitUnknown) reason.push("We could not compare the other clothes with the original photo.");
    return {
      verdict: "warn", reason: reason.join(" "),
      nextStep: "Show the preview with the caption, or look at it once yourself.", shopperCaption: CAPTION[spoken[0] ?? AROUND] ?? "AI preview. Details may differ from the real garment.",
    };
  }
  const passed = list(checks.filter((c) => c !== AROUND && c !== "place").map((c) => WORD[c] ?? c));
  return { verdict: "safe", reason: `The ${passed} match the real product.`, nextStep: "Show it. We will tell you if a recheck finds a change.", shopperCaption: null };
}

/** How many times over its tolerance a finding is. Lets the worst change lead. */
function excess(f: Finding): number {
  if (f.measured === null || !f.tolerance) return 1;
  // Agreement scores count down from 1, everything else counts up from 0.
  return f.unit === "ratio" ? (1 - f.measured) / Math.max(0.05, 1 - f.tolerance) : Math.abs(f.measured) / f.tolerance;
}

function spokenFor(check: CheckId, shirt: Reading | null): boolean {
  const needed = SPEAKS_FOR[check];
  if (!shirt || !needed) return false;
  return needed.every((id) => shirt.findings.some((f) => f.check === id && f.outcome === "ok"));
}

const RANK: Record<Verdict, number> = { safe: 0, warn: 1, check: 2 };
export const isWorse = (now: Verdict, before: Verdict): boolean => RANK[now] > RANK[before];
