import type { ContentHash } from "@/core/domain";
import type { TryOnRequest } from "@/server/contracts";
import { sha256Hex } from "@/server/store/memory-store";

/**
 * A request that may belong to a recheck. Round 1 is the first check. A later round must buy every picture again,
 * so it needs its own key. contracts.ts is not changed, so the round rides along on the request object.
 */
export type RoundedRequest = TryOnRequest & { round?: number };

/**
 * The ledger and replay key for one try-on. Built only from what Clothsy sees plus the repeat and round numbers,
 * so the same photos and title share one credit whichever person id, garment id or purpose asks.
 * Round 1 hashes exactly the list it always did, so keys already in ledgers and replay packs stay valid.
 */
export function requestKey(request: RoundedRequest): ContentHash {
  const round = request.round ?? 1;
  // A bad round must never quietly share a key with another round.
  if (!Number.isInteger(round) || round < 1) throw new RangeError(`The round must be a whole number of 1 or more, not ${round}.`);
  const parts = ["v1", request.person.hash, request.garmentImage.hash, request.title, request.repeat, ...(round > 1 ? [round] : [])];
  return sha256Hex(new TextEncoder().encode(JSON.stringify(parts)));
}
