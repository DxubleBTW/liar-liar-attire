import { readdirSync } from "node:fs";
import { expect, it } from "vitest";
import { CHAPTERS, type Chapter } from "@/ui/film/chapters";
import { stillName, STILLS } from "@/ui/film/stills";

/** The verdict and blind test tabs get their words from measured results, so they are not in the list. */
const MEASURED: Record<string, number> = { verdicts: 3, blind: 3 };
const wanted = CHAPTERS.flatMap((c: Chapter) => Array.from({ length: c.tabs?.length ?? MEASURED[c.id] ?? 1 }, (_, tab) => [stillName(c.id, tab, false), ...(c.id === "clothes" || c.id === "wrong" ? [stillName(c.id, tab, true)] : [])]).flat());

it.each(["wide", "tall"])("has a %s picture of every scene and tab, and no old ones", (shape) => {
  expect(readdirSync(`public${STILLS}/${shape}`).sort()).toEqual(wanted.map((n) => `${n}.webp`).sort());
});
