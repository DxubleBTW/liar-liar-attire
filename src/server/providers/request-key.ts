import type { ContentHash } from "@/core/domain";
import type { TryOnRequest } from "@/server/contracts";
import { sha256Hex } from "@/server/store/memory-store";

/**
 * The ledger and replay key for one try-on. Built only from what Clothsy sees plus the repeat number,
 * so the same photos and title share one credit whichever person id, garment id or purpose asks.
 */
export function requestKey(request: TryOnRequest): ContentHash {
  const parts = ["v1", request.person.hash, request.garmentImage.hash, request.title, request.repeat];
  return sha256Hex(new TextEncoder().encode(JSON.stringify(parts)));
}
