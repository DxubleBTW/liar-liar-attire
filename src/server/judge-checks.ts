/**
 * Small live checks that a judge can start in the browser with a private code, so nobody needs a key to see a real
 * try-on. Only our own test photos are sent, so no visitor's photo is ever sent or kept. The ledger's budget is the
 * hard limit. The day's share only keeps one busy day from using it all.
 */
import { createHash, timingSafeEqual } from "node:crypto";
import type { Run } from "@/core/domain";
import type { CreditLedger, CreditPurpose, RecordStore } from "./contracts";
import { costOf } from "./cost";
import { garmentInput, titleOf } from "./garments";
import type { PhotoSource } from "./photos";
import type { RoundedRequest } from "./providers/request-key";
import { createDailyCap } from "./rate-limit";

/** New credits per UTC day, over all judges together. */
export const JUDGE_DAILY_CREDITS = 8;
/** Letters and digits in the code. A shorter one could be guessed, so it counts as not set. */
const SHORTEST_CODE = 12;

const plain = (code: string): string => code.toLowerCase().replace(/[^a-z0-9]/g, "");
const digest = (code: string): Buffer => createHash("sha256").update(plain(code)).digest();

export interface JudgeChecks {
  /** False unless live try-ons are on, there is a key and a budget, and a long enough code is set. */
  readonly offered: boolean;
  /** Spaces, dashes and capitals do not matter. */
  fits(code: string): boolean;
  /** New credits a judge can use right now: what is left today or what is left at all, whichever is less. */
  left(): Promise<number>;
  /** Sets the day's credits aside for the runs that are not paid for yet, all or nothing. */
  allow(runs: readonly Run[]): Promise<"yes" | "not-today" | "used-up">;
}

export function createJudgeChecks(options: {
  /** Live try-ons are switched on and could be paid for. */
  paid: boolean;
  code: string | undefined;
  records: RecordStore;
  ledger: CreditLedger;
  photos: PhotoSource;
  purpose: CreditPurpose;
  now: () => Date;
}): JudgeChecks {
  const { paid, code = "", records, ledger, photos, purpose, now } = options;
  const offered = paid && plain(code).length >= SHORTEST_CODE;
  const wanted = digest(code);
  const day = createDailyCap(records, { name: "judge-credits", limit: JUDGE_DAILY_CREDITS, now });

  async function requestOf({ personId, garment, repeat }: Run): Promise<RoundedRequest> {
    const person = await photos.photo(personId);
    if (!person) throw new Error(`There is no photo of ${personId}.`);
    return { personId, garment, repeat, person, garmentImage: await garmentInput(garment), title: titleOf(garment), purpose };
  }

  return {
    offered,
    fits: (given) => offered && timingSafeEqual(digest(given), wanted),
    left: async () => (offered ? Math.min(await day.left(), (await ledger.summary()).left) : 0),
    async allow(runs) {
      const { toPay, unsure } = await costOf(await Promise.all(runs.map(requestOf)), ledger);
      // The ledger already counts the unsure ones as used.
      const needed = toPay - unsure;
      if (needed === 0) return "yes";
      if (needed > (await ledger.summary()).left) return "used-up";
      return (await day.take(needed)).ok ? "yes" : "not-today";
    },
  };
}
