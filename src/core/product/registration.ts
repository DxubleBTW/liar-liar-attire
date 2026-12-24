import { PATCHES, patchValue } from "../image/patches";
import type { Raster } from "../image/raster";
import { median } from "../image/raster";

/**
 * Do two pictures show the same person in the same spot? We compare the head and the wall, which a try-on has no reason
 * to touch. Legs do not count: engines repaint trousers without moving anybody, and the outfit check reports that.
 */
export function registered(before: Raster, after: Raster, limits: { channelDifference: number; changedShare: number }): boolean {
  if (before.width !== after.width || before.height !== after.height) return false;
  for (let channel = 0; channel < 3; channel++) {
    const head: number[] = [], wall: number[] = [];
    for (let y = 0; y < PATCHES.rows; y++) for (let x = 0; x < PATCHES.cols; x++) {
      const region = y < 8 && x >= 12 && x < 28 ? head : x < 2 || x >= 38 ? wall : null;
      if (region) region.push(patchValue(after, x, y, channel) - patchValue(before, x, y, channel));
    }
    const light = median(wall);
    // Ignore small changes to facial features. Moving a head changes a whole edge.
    if ([head, wall].some(region => region.filter(d => Math.abs(d - light) > limits.channelDifference).length > region.length * limits.changedShare)) return false;
  }
  return true;
}
