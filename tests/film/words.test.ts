import { describe, expect, it } from "vitest";
import { CHAPTERS } from "@/ui/film/chapters";
import { inHundred, letters } from "@/ui/film/words";

describe("letters", () => {
  it("marks only the letter that is a fib", () => {
    const [word] = letters("fibs", "ribs");
    expect(word).toEqual([{ says: "f", fib: "r" }, { says: "i" }, { says: "b" }, { says: "s" }]);
  });
  it("marks both letters when two trade places", () => {
    expect(letters("wrong", "worng")[0]!.filter((l) => l.fib)).toEqual([{ says: "r", fib: "o" }, { says: "o", fib: "r" }]);
  });
  it("keeps words apart, so a line never breaks inside one", () => {
    expect(letters("one shirt", "one skirt").map((w) => w.map((l) => l.says).join(""))).toEqual(["one", "shirt"]);
  });
  it("refuses a fib of another length, because the letters could not turn over in place", () => {
    expect(() => letters("shirt", "shirts")).toThrow(/same length/);
  });
});

describe("the chapter titles", () => {
  it.each(CHAPTERS.map((c) => [c.title, c.fib] as const))("“%s” arrives with one or two wrong letters", (title, fib) => {
    const wrong = letters(title, fib).flat().filter((l) => l.fib).length;
    expect(wrong).toBeGreaterThanOrEqual(1);
    expect(wrong).toBeLessThanOrEqual(2);
  });
});

describe("inHundred", () => {
  it("always adds up to 100", () => {
    expect(inHundred([167, 8, 18])).toEqual([87, 4, 9]);
    expect(inHundred([63, 11, 6])).toEqual([79, 14, 7]);
    expect(inHundred([1, 1, 1]).reduce((a, b) => a + b)).toBe(100);
  });
  it("never turns a real miss into none", () => {
    expect(inHundred([999, 0, 1])).toEqual([99, 0, 1]);
  });
});
