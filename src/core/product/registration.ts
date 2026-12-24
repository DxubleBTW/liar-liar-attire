import type { Raster } from "../image/raster";
import { median } from "../image/raster";

/** Compare blurred patches outside the shirt. A light change shifts most patches together. */
export function registered(before: Raster, after: Raster, legsVisible: boolean, limits: { channelDifference: number; changedShare: number }): boolean {
  if (before.width !== after.width || before.height !== after.height) return false;
  const patch = (image: Raster, x: number, y: number, channel: number): number => {
    let sum = 0;
    for (let j = 0; j < 6; j++) for (let i = 0; i < 6; i++) {
      const col = Math.floor((x + (i + 0.5) / 6) * image.width / 40);
      const row = Math.floor((y + (j + 0.5) / 6) * image.height / 60);
      const k = (row * image.width + col) * 4;
      sum += image.data[k + channel]!;
    }
    return sum / 36;
  };
  for (let channel = 0; channel < 3; channel++) {
    const head: number[] = [], wall: number[] = [], legs: number[] = [];
    for (let y = 0; y < 60; y++) for (let x = 0; x < 40; x++) {
      const region = y < 8 && x >= 12 && x < 28 ? head :
        legsVisible && y >= 50 && x >= 10 && x < 30 ? legs :
        x < 2 || x >= 38 ? wall : null;
      if (region) region.push(patch(after, x, y, channel) - patch(before, x, y, channel));
    }
    const light = median(wall);
    // Ignore small changes to facial features. Moving a head or legs changes a whole edge.
    if ([head, wall, legs].some(region => region.filter(d => Math.abs(d - light) > limits.channelDifference).length > region.length * limits.changedShare)) return false;
  }
  return true;
}
