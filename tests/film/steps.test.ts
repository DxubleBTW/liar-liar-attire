import { describe, expect, it } from "vitest";
import { nextPlace, WheelSteps } from "@/ui/film/steps";

/** Plays [delta, ms since the last one] and counts the scenes moved. */
const play = (events: readonly (readonly [number, number])[]): number => {
  const wheel = new WheelSteps();
  let now = 1000;
  return events.reduce((sum, [delta, wait]) => sum + wheel.push(delta, (now += wait)), 0);
};

describe("one push of the wheel, one scene", () => {
  it("moves on the first click of a mouse wheel, both ways", () => {
    expect(play([[100, 500]])).toBe(1);
    expect(play([[-100, 500]])).toBe(-1);
  });
  it("moves once for a trackpad flick, however long it rolls out", () => {
    const flick = [4, 18, 60, 110, 96, 84, 73, 64, 56, 49, 43, 37, 32, 28, 25, 22, 19, 16, 14, 12, 10, 9, 8, 7, 6, 5, 4, 3, 2, 1];
    expect(play(flick.map((d) => [d, 16] as const))).toBe(1);
  });
  it("moves again for a second flick, even before the first has rolled out", () => {
    const flick = [4, 40, 110, 90, 70, 55, 43, 34, 27, 21, 16, 13, 10, 8, 6, 5, 4, 4, 3, 3, 3, 2, 2, 2, 2, 2, 2];
    expect(play([...flick, ...flick].map((d) => [d, 16] as const))).toBe(2);
  });
  it("keeps moving while a mouse wheel is turned, but not at every click", () => {
    const moved = play(Array.from({ length: 12 }, () => [100, 90] as const));
    expect(moved).toBeGreaterThanOrEqual(2);
    expect(moved).toBeLessThanOrEqual(4);
  });
  it("does nothing for a finger that only rests on the trackpad", () => {
    expect(play([[1, 500], [-1, 16], [1, 16], [2, 16]])).toBe(0);
  });
});

describe("the scene for a place on the page", () => {
  it("changes a third of the way, in the direction of the scroll", () => {
    expect(nextPlace(0.2, 0, 8)).toBe(0);
    expect(nextPlace(0.35, 0, 8)).toBe(1);
    expect(nextPlace(0.8, 1, 8)).toBe(1);
    expect(nextPlace(0.65, 1, 8)).toBe(0);
  });
  it("jumps far when the scroll bar does, and never past the ends", () => {
    expect(nextPlace(5.1, 0, 8)).toBe(5);
    expect(nextPlace(9.4, 2, 8)).toBe(8);
    expect(nextPlace(-0.5, 2, 8)).toBe(0);
  });
});
