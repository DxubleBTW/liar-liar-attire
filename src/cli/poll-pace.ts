/**
 * Keeps live-check inside Clothsy's poll limit: 60 polls a minute for the whole account, however many
 * try-ons are running. We stay well under it, so another tool or the web app can still poll.
 */
import { POLL_MS } from "./first-live-test";
import type { Clock } from "./terminal";

export const MAX_POLLS_PER_MINUTE = 45;
const MINUTE_MS = 60_000;

/** The wait before the next round of polls: POLL_MS for each running try-on, because each one is polled once. */
export const pollGap = (running: number): number => POLL_MS * Math.max(1, running);

export interface PollPacer {
  /** Waits until `count` more polls fit into the last minute, then counts them as sent. */
  room(count: number): Promise<void>;
}

export function createPollPacer(clock: Clock, limit = MAX_POLLS_PER_MINUTE): PollPacer {
  const sent: number[] = [];
  const forget = (): void => {
    const since = clock.now().getTime() - MINUTE_MS;
    while (sent.length > 0 && (sent[0] ?? 0) <= since) sent.shift();
  };
  return {
    async room(count) {
      forget();
      while (sent.length > 0 && sent.length + count > limit) {
        // Sleep until the oldest poll leaves the minute, then look again.
        await clock.sleep(Math.max(1, (sent[0] ?? 0) + MINUTE_MS - clock.now().getTime()));
        forget();
      }
      const at = clock.now().getTime();
      for (let i = 0; i < count; i++) sent.push(at);
    },
  };
}
