/**
 * The credit ledger. Every paid Clothsy try-on holds a reservation here first, so a repeat, a retry
 * or a second process can never pay twice for the same key.
 * All entries live in one record (ledger/credits) and every change goes through records.update().
 */
import { z } from "zod";
import { ContentHashSchema } from "@/core/domain";
import {
  CREDIT_PLAN,
  type CreditLedger,
  type CreditPurpose,
  type LedgerEntry,
  type RecordStore,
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

const EntrySchema = z.object({
  key: z.string().min(1),
  attempt: z.number().int().min(1),
  purpose: z.enum(PURPOSES),
  state: z.enum(["reserved", "spent", "refunded"]),
  tryOnId: z.string().min(1).nullable(),
  result: ResultSchema.nullable(),
  createdAt: z.string(),
  updatedAt: z.string(),
}) satisfies z.ZodType<LedgerEntry>;

const LedgerFileSchema = z
  .object({ schema: z.literal(1), entries: z.array(EntrySchema) })
  .refine((file) => new Set(file.entries.map((e) => e.key)).size === file.entries.length, {
    message: "Each key may appear only once.",
  });
type LedgerFile = z.infer<typeof LedgerFileSchema>;

const KeySchema = z.string().min(1).max(512);
const TryOnIdSchema = z.string().min(1);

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
const copy = (entry: LedgerEntry): LedgerEntry => structuredClone(entry);

export function createLedger(records: RecordStore, options: { budget: number; now?: () => Date }): CreditLedger {
  const budget = z.number().int().nonnegative().parse(options.budget);
  const now = options.now ?? (() => new Date());

  const load = async (): Promise<LedgerFile> => parseLedger(await records.read(COLLECTION, RECORD_ID));

  /** Runs one change on the whole ledger under the store's update lock. */
  async function change<R>(key: string, apply: (file: LedgerFile, entry: LedgerEntry | undefined, at: string) => R): Promise<R> {
    let outcome: { value: R } | undefined;
    await records.update(COLLECTION, RECORD_ID, (current) => {
      const file = parseLedger(current);
      outcome = { value: apply(file, file.entries.find((e) => e.key === key), now().toISOString()) };
      return file;
    });
    if (!outcome) throw new Error("Ledger update finished without running its change.");
    return outcome.value;
  }

  const mustExist = (entry: LedgerEntry | undefined, key: string): LedgerEntry => {
    if (!entry) throw new Error(`No ledger entry for key ${JSON.stringify(key)}.`);
    return entry;
  };

  return {
    async reserve(rawKey, rawPurpose) {
      const key = KeySchema.parse(rawKey);
      const purpose = EntrySchema.shape.purpose.parse(rawPurpose);
      return change(key, (file, entry, at): Reservation => {
        if (entry && entry.state !== "refunded") return { status: "existing", entry: copy(entry) };

        const used = file.entries.filter(counts);
        if (used.length + 1 > budget) return { status: "blocked", reason: "total-budget" };
        if (used.filter((e) => e.purpose === purpose).length + 1 > CREDIT_PLAN[purpose]) {
          return { status: "blocked", reason: "purpose-budget" };
        }

        if (entry) {
          entry.attempt += 1;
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

    async attachTryOn(key, rawTryOnId) {
      const tryOnId = TryOnIdSchema.parse(rawTryOnId);
      await change(key, (file, found, at) => {
        const entry = mustExist(found, key);
        if (entry.tryOnId === tryOnId) return;
        if (entry.state === "refunded") {
          throw new Error(`Ledger entry ${JSON.stringify(key)} was refunded, so try-on ${tryOnId} cannot be attached to it.`);
        }
        const owner = file.entries.find((e) => e.tryOnId === tryOnId);
        if (owner) throw new Error(`Try-on ${tryOnId} already belongs to ledger entry ${JSON.stringify(owner.key)}.`);
        if (entry.tryOnId !== null) {
          throw new Error(`Ledger entry ${JSON.stringify(key)} already belongs to try-on ${entry.tryOnId}, not ${tryOnId}.`);
        }
        entry.tryOnId = tryOnId;
        entry.updatedAt = at;
      });
    },

    async settle(key, rawResult) {
      const result = ResultSchema.parse(rawResult);
      await change(key, (_file, found, at) => {
        const entry = mustExist(found, key);
        if (entry.state === "refunded") throw new Error(`Ledger entry ${JSON.stringify(key)} was refunded and cannot be settled.`);
        if (entry.state === "spent") {
          if (entry.result?.image === result.image) return;
          throw new Error(`Ledger entry ${JSON.stringify(key)} is already settled with a different image.`);
        }
        entry.state = "spent";
        entry.result = result;
        entry.updatedAt = at;
      });
    },

    async refund(key) {
      await change(key, (_file, found, at) => {
        const entry = mustExist(found, key);
        if (entry.state === "refunded") return;
        if (entry.state === "spent") throw new Error(`Ledger entry ${JSON.stringify(key)} is spent and cannot be refunded.`);
        entry.state = "refunded";
        entry.updatedAt = at;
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
      const used = (await load()).entries.filter(counts);
      const line = (purpose: CreditPurpose) => ({
        planned: CREDIT_PLAN[purpose],
        used: used.filter((e) => e.purpose === purpose).length,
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
