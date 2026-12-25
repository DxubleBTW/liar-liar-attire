/** What a set of try-ons may still cost, worked out from the ledger before anything is sent. */
import type { CreditLedger } from "./contracts";
import { requestKey, type RoundedRequest } from "./providers/request-key";

export interface Cost {
  /** Try-ons in the plan. */
  total: number;
  /** The most that can be charged: new, refunded, discarded and unsure try-ons. The rest are surely paid for. */
  toPay: number;
  /**
   * How many of toPay may already be paid: reserved with no try-on id, because a create may have gone out
   * before the run stopped. Sending the same Idempotency-Key again costs nothing if it did.
   * The ledger already counts these as used.
   */
  unsure: number;
}

/**
 * Counts what may still be charged. A refunded or discarded entry buys a new attempt. A reserved entry with a
 * try-on id is polled, not bought again; one without may or may not have reached Clothsy.
 */
export async function costOf(requests: readonly RoundedRequest[], ledger: Pick<CreditLedger, "find">): Promise<Cost> {
  const keys = [...new Set(requests.map(requestKey))];
  let toPay = 0;
  let unsure = 0;
  for (const key of keys) {
    const entry = await ledger.find(key);
    if (!entry || entry.state === "refunded" || entry.state === "discarded") toPay++;
    else if (entry.state === "reserved" && entry.tryOnId === null) {
      toPay++;
      unsure++;
    }
  }
  return { total: keys.length, toPay, unsure };
}
