import { PATCHES, patchValue } from "../image/patches";
import type { Raster } from "../image/raster";
import { median } from "../image/raster";

/** Rows of the patch grid the head may fill, and the fewest patches that can tell a moved head from a moved hair. */
const HEAD = { rows: 8, left: 12, right: 28, fewest: 16 } as const;

/**
 * Do two pictures show the same person in the same spot? We compare the head and the wall, which a try-on has no reason
 * to touch. Legs do not count: engines repaint trousers without moving anybody, and the outfit check reports that.
 * `collarY` is the highest point of the shirt. In a photo cut off at the neck only the strip above it is head.
 */
export function registered(before: Raster, after: Raster, collarY: number, limits: { channelDifference: number; changedShare: number }): boolean {
  if (before.width !== after.width || before.height !== after.height) return false;
  // One row of room, because a new collar may sit a little higher than the ruler says.
  const bottom = Math.min(HEAD.rows, Math.floor((collarY / before.height) * PATCHES.rows) - 1);
  if (bottom * (HEAD.right - HEAD.left) < HEAD.fewest) return false;
  for (let channel = 0; channel < 3; channel++) {
    const head: number[] = [], wall: number[] = [];
    for (let y = 0; y < PATCHES.rows; y++) for (let x = 0; x < PATCHES.cols; x++) {
      const region = y < bottom && x >= HEAD.left && x < HEAD.right ? head : x < 2 || x >= 38 ? wall : null;
      if (region) region.push(patchValue(after, x, y, channel) - patchValue(before, x, y, channel));
    }
    const light = median(wall);
    // Ignore small changes to facial features. Moving a head changes a whole edge.
    if ([head, wall].some(region => region.filter(d => Math.abs(d - light) > limits.channelDifference).length > region.length * limits.changedShare)) return false;
  }
  return true;
}
