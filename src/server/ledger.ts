/**
 * The credit ledger. Every paid Clothsy try-on holds a reservation here first, so a repeat, a retry
 * or a second process can never pay twice for the same key.
 * All entries live in one record (ledger/credits) and every change goes through records.update().
 */
import { z } from "zod";
import { ContentHashSchema, type ContentHash } from "@/core/domain";
import {
  CREDIT_PLAN,
  type CreditLedger,
  type CreditPurpose,
  type LedgerEntry,
  type RecordStore,
  type Refund,
  type Reservation,
} from "@/server/contracts";

const COLLECTION = "ledger";
const RECORD_ID = "credits";

const PURPOSES = {
  "first-test": "first-test",
  calibration: "calibration",
  demo: "demo",
  products: "products",
  reserve: "reserve",
} as const satisfies { [P in CreditPurpose]: P };

const ResultSchema = z.object({
  image: ContentHashSchema,
  mime: z.enum(["image/jpeg", "image/png"]),
  capturedAt: z.string().min(1),
  latencyMs: z.number().nonnegative(),
});

const RetiredSchema = z.object({
  attempt: z.number().int().min(1),
  purpose: z.enum(PURPOSES),
  tryOnId: z.string().min(1).nullable(),
});

const EntrySchema = z.object({
  key: z.string().min(1),
  attempt: z.number().int().min(1),
  purpose: z.enum(PURPOSES),
  state: z.enum(["reserved", "spent", "refunded", "discarded"]),
  tryOnId: z.string().min(1).nullable(),
  result: ResultSchema.nullable(),
  joined: z.literal(true).exactOptional(),
  // Absent on ledgers written before discarding existed, and on keys that never had a picture deleted.
  retired: z.array(RetiredSchema).exactOptional(),
  createdAt: z.string(),
  updatedAt: z.string(),
  sentAt: z.string().exactOptional(),
}) satisfies z.ZodType<LedgerEntry>;

const LedgerFileSchema = z
  .object({ schema: z.literal(1), entries: z.array(EntrySchema) })
  .refine((file) => new Set(file.entries.map((e) => e.key)).size === file.entries.length, {
    message: "Each key may appear only once.",
  });
type LedgerFile = z.infer<typeof LedgerFileSchema>;

const KeySchema = z.string().min(1).max(512);
const TryOnIdSchema = z.string().min(1);
const AttachTargetSchema = z.object({ attempt: z.number().int().min(1), tryOnId: TryOnIdSchema, sentAt: z.string().exactOptional() });
const RefundTargetSchema = z.object({ attempt: z.number().int().min(1), tryOnId: TryOnIdSchema.nullable() });

/** A missing record is an empty ledger. Anything that does not parse stops everything. */
function parseLedger(current: unknown): LedgerFile {
  if (current === null) return { schema: 1, entries: [] };
  const parsed = LedgerFileSchema.safeParse(current);
  if (!parsed.success) {
    throw new Error(
      `The credit ledger (${COLLECTION}/${RECORD_ID}) does not match its schema, so no credits can be used until it is fixed by hand: ${z.prettifyError(parsed.error)}`,
    );
  }
  return parsed.data;
}

const counts = (entry: LedgerEntry): boolean => entry.state !== "refunded";
/** One purpose per credit counted as used: every current attempt that is not refunded, and every retired one. */
const usedPurposes = (entries: readonly LedgerEntry[]): CreditPurpose[] =>
  entries.flatMap((e) => [...(counts(e) ? [e.purpose] : []), ...(e.retired ?? []).map((r) => r.purpose)]);
const copy = (entry: LedgerEntry): LedgerEntry => structuredClone(entry);

/**
 * Every picture a spent entry points to. The next identical request reuses these instead of paying,
 * so nothing may delete them except a deliberate discard().
 */
export async function imagesInLedger(records: RecordStore): Promise<Set<ContentHash>> {
  const file = parseLedger(await records.read(COLLECTION, RECORD_ID));
  return new Set(file.entries.flatMap((e) => (e.result ? [e.result.image] : [])));
}

export function createLedger(records: RecordStore, options: { budget: number; now?: () => Date }): CreditLedger {
  const budget = z.number().int().nonnegative().parse(options.budget);
  const now = options.now ?? (() => new Date());

  const load = async (): Promise<LedgerFile> => parseLedger(await records.read(COLLECTION, RECORD_ID));

  /** Runs one change on the whole ledger under the store's update lock. */
  async function changeAll<R>(apply: (file: LedgerFile, at: string) => R): Promise<R> {
    let outcome: { value: R } | undefined;
    await records.update(COLLECTION, RECORD_ID, (current) => {
      const file = parseLedger(current);
      outcome = { value: apply(file, now().toISOString()) };
      return file;
    });
    if (!outcome) throw new Error("Ledger update finished without running its change.");
    return outcome.value;
  }

  const change = <R>(key: string, apply: (file: LedgerFile, entry: LedgerEntry | undefined, at: string) => R): Promise<R> =>
    changeAll((file, at) => apply(file, file.entries.find((e) => e.key === key), at));

  const mustExist = (entry: LedgerEntry | undefined, key: string): LedgerEntry => {
    if (!entry) throw new Error(`No ledger entry for key ${JSON.stringify(key)}.`);
    return entry;
  };

  return {
    async reserve(rawKey, rawPurpose) {
      const key = KeySchema.parse(rawKey);
      const purpose = EntrySchema.shape.purpose.parse(rawPurpose);
      return change(key, (file, entry, at): Reservation => {
        if (entry && entry.state !== "refunded" && entry.state !== "discarded") {
          // Remember the join before a second create can leave this process.
          if (entry.state === "reserved" && entry.tryOnId === null) entry.joined = true;
          return { status: "existing", entry: copy(entry) };
        }

        // A discarded attempt is already counted in used, and stays counted once it moves to retired.
        const used = usedPurposes(file.entries);
        if (used.length + 1 > budget) return { status: "blocked", reason: "total-budget" };
        if (used.filter((p) => p === purpose).length + 1 > CREDIT_PLAN[purpose]) {
          return { status: "blocked", reason: "purpose-budget" };
        }

        if (entry) {
          if (entry.state === "discarded") {
            entry.retired = [...(entry.retired ?? []), { attempt: entry.attempt, purpose: entry.purpose, tryOnId: entry.tryOnId }];
          }
          if (entry.tryOnId !== null) entry.attempt += 1;
          delete entry.joined;
          delete entry.sentAt;
          entry.purpose = purpose;
          entry.state = "reserved";
          entry.tryOnId = null;
          entry.result = null;
          entry.updatedAt = at;
          return { status: "fresh", entry: copy(entry) };
        }
        const fresh: LedgerEntry = {
          key,
          attempt: 1,
          purpose,
          state: "reserved",
          tryOnId: null,
          result: null,
          createdAt: at,
          updatedAt: at,
        };
        file.entries.push(fresh);
        return { status: "fresh", entry: copy(fresh) };
      });
    },

    async attachTryOn(key, rawTarget) {
      const { attempt, tryOnId, sentAt } = AttachTargetSchema.parse(rawTarget);
      return change(key, (file, found, at) => {
        const entry = mustExist(found, key);
        if (entry.attempt !== attempt || entry.tryOnId === tryOnId) return copy(entry);
        if (entry.state === "discarded") {
          throw new Error(`Ledger entry ${JSON.stringify(key)} was discarded, so try-on ${tryOnId} cannot be attached to it.`);
        }
        const owner = file.entries.find((e) => e.tryOnId === tryOnId);
        if (owner) throw new Error(`Try-on ${tryOnId} already belongs to ledger entry ${JSON.stringify(owner.key)}.`);
        if (entry.tryOnId !== null) {
          throw new Error(`Ledger entry ${JSON.stringify(key)} already belongs to try-on ${entry.tryOnId}, not ${tryOnId}.`);
        }
        entry.tryOnId = tryOnId;
        if (sentAt) entry.sentAt = sentAt;
        entry.state = "reserved";
        entry.updatedAt = at;
        return copy(entry);
      });
    },

    async settle(key, rawResult) {
      const result = ResultSchema.parse(rawResult);
      await change(key, (_file, found, at) => {
        const entry = mustExist(found, key);
        // A discarded picture was deleted on purpose; settling again would bring it back.
        if (entry.state === "refunded" || entry.state === "discarded") {
          throw new Error(`Ledger entry ${JSON.stringify(key)} was ${entry.state} and cannot be settled.`);
        }
        if (entry.state === "spent") {
          if (entry.result?.image === result.image) return;
          throw new Error(`Ledger entry ${JSON.stringify(key)} is already settled with a different image.`);
        }
        entry.state = "spent";
        entry.result = result;
        entry.updatedAt = at;
      });
    },

    async refund(key, rawTarget) {
      const target = RefundTargetSchema.parse(rawTarget);
      return change(key, (_file, found, at): Refund => {
        const entry = mustExist(found, key);
        if (entry.attempt !== target.attempt) return { status: "kept", entry: copy(entry) };
        if (entry.state === "refunded") return { status: "refunded", entry: copy(entry) };
        // One worker's rejection does not rule out another worker's pending charge.
        if (entry.joined && target.tryOnId === null) return { status: "kept", entry: copy(entry) };
        // A spent entry, or a try-on attached by another worker after the caller looked, means a
        // create went out and may be paid. Refunding now would let the next start buy it twice.
        if (entry.state !== "reserved" || entry.tryOnId !== target.tryOnId) return { status: "kept", entry: copy(entry) };
        entry.state = "refunded";
        entry.updatedAt = at;
        return { status: "refunded", entry: copy(entry) };
      });
    },

    async discard(rawImage) {
      const image = ContentHashSchema.parse(rawImage);
      return changeAll((file, at) => {
        const hits = file.entries.filter((e) => e.state === "spent" && e.result?.image === image);
        for (const entry of hits) {
          // The try-on id stays as a record of what was paid for. The result goes, so nothing points at missing bytes.
          entry.state = "discarded";
          entry.result = null;
          entry.updatedAt = at;
        }
        return hits.length;
      });
    },

    async find(key) {
      const entry = (await load()).entries.find((e) => e.key === key);
      return entry ? copy(entry) : null;
    },

    async findByTryOn(tryOnId) {
      const entry = (await load()).entries.find((e) => e.tryOnId === tryOnId);
      return entry ? copy(entry) : null;
    },

    async summary() {
      const used = usedPurposes((await load()).entries);
      const line = (purpose: CreditPurpose) => ({
        planned: CREDIT_PLAN[purpose],
        used: used.filter((p) => p === purpose).length,
      });
      return {
        budget,
        used: used.length,
        left: Math.max(0, budget - used.length),
        byPurpose: {
          "first-test": line("first-test"),
          calibration: line("calibration"),
          demo: line("demo"),
          products: line("products"),
          reserve: line("reserve"),
        },
      };
    },
  };
}
