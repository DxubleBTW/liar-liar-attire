/** Turns scrolling into scenes: one push, one scene. No browser in here, so it can be tested. */

/** A pause this long ends a push, in ms. */
const PAUSE = 140;
/** The shortest time between two scenes while somebody keeps pushing. */
const REST = 380;
/** Less than this is a finger resting on the trackpad. */
const TOUCH = 5;

export class WheelSteps {
  private last = -Infinity;
  private stepped = -Infinity;
  private sum = 0;
  private done = false;
  private size = 0;

  /** Takes one wheel event. Returns 1 or -1 when it moves a scene. */
  push(delta: number, now: number): -1 | 0 | 1 {
    const size = Math.abs(delta);
    if (now - this.last > PAUSE || Math.sign(delta) * this.sum < 0) { this.sum = 0; this.done = false; }
    // A trackpad keeps sending smaller and smaller steps after a flick. A bigger one is a new flick, and an equal one a mouse wheel.
    else if (this.done && now - this.stepped > REST && ((size > this.size * 1.4 && size > TOUCH) || (size >= 50 && size === this.size))) { this.sum = 0; this.done = false; }
    this.last = now;
    this.size = size;
    this.sum += delta;
    if (this.done || Math.abs(this.sum) < TOUCH) return 0;
    this.done = true;
    this.stepped = now;
    return this.sum > 0 ? 1 : -1;
  }
}

/** How far into the next scene the page has to be scrolled before it comes on. */
const ENTER = 0.3;
/** For the scroll bar, find in page and other ways to move that are not a push. */
export function nextPlace(place: number, now: number, last: number): number {
  const next = place > now + ENTER ? Math.ceil(place - ENTER) : place < now - ENTER ? Math.floor(place + ENTER) : now;
  return Math.min(last, Math.max(0, next));
}
