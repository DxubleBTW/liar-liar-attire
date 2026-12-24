/** Checking a paid audit again: which round it was, and the command that starts the next one. */
import type { Audit } from "./domain";

/** Rechecks per plan. A cap keeps a typo such as --round 20000 from looking like a plan. */
export const MAX_ROUND = 99;

/** The round a live-check audit id belongs to. 1 for any other id. */
export function roundOfAuditId(id: string): number {
  const found = /^live-[a-f0-9]{20}-r(\d+)$/.exec(id)?.[1];
  return found === undefined ? 1 : Number(found);
}

/** Shows the price of the next round and sends nothing. Null after the last round. */
export function recheckCommand(audit: Pick<Audit, "id" | "productIds" | "personIds"> & { runs: readonly { repeat: number }[] }): string | null {
  const round = roundOfAuditId(audit.id) + 1;
  if (round > MAX_ROUND) return null;
  const repeats = Math.max(1, ...audit.runs.map((run) => run.repeat));
  return `npm run live-check -- --products ${audit.productIds.join(",")} --people ${audit.personIds.join(",")} --repeats ${repeats} --purpose demo --name "Recheck" --round ${round} --baseline ${audit.id}`;
}
