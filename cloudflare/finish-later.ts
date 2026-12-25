/**
 * Finishes a judge's live check when nobody has its page open. The page moves a check forward while someone watches.
 * Clothsy deletes a finished picture after 24 hours, so a check nobody returns to would lose what we paid for, and the
 * time the page was closed would count as Clothsy's. So the site wakes itself up and takes the steps too.
 */
export interface FinisherStorage {
  get<T>(key: string): Promise<T | undefined>;
  put(key: string, value: unknown): Promise<void>;
  /** One alarm at a time. A new one replaces the old one. */
  setAlarm(at: number): Promise<void>;
}

/** A little more than the app allows itself between two steps of one check. */
export const STEP_MS = 3_000;
/** The app gives up on a picture after 30 minutes and then says so on the page. */
export const GIVE_UP_MS = 35 * 60_000;

const KEY = "unfinished-checks";
/** Check ids, each with the time it was handed over. */
type Unfinished = Record<string, number>;

export function createFinisher({ storage, step, now = Date.now }: {
  storage: FinisherStorage;
  /** Moves one check forward. True once nothing is left to do for it. */
  step: (id: string) => Promise<boolean>;
  now?: () => number;
}) {
  const list = async (): Promise<Unfinished> => (await storage.get<Unfinished>(KEY)) ?? {};

  return {
    async add(id: string): Promise<void> {
      await storage.put(KEY, { ...(await list()), [id]: now() });
      await storage.setAlarm(now() + STEP_MS);
    },

    /** Never throws: Cloudflare stops ringing after a few errors in a row. */
    async ring(): Promise<void> {
      const before = await list();
      const over = new Set<string>();
      await Promise.all(Object.entries(before).map(async ([id, since]) => {
        try {
          if ((await step(id)) || now() - since > GIVE_UP_MS) over.add(id);
        } catch (error) {
          console.error(`Could not move check ${id} forward`, error);
          if (now() - since > GIVE_UP_MS) over.add(id);
        }
      }));
      // Read again: a check may have been handed over, or handed over once more, while the steps ran.
      const left = Object.fromEntries(Object.entries(await list()).filter(([id, since]) => !over.has(id) || since !== before[id]));
      await storage.put(KEY, left);
      if (Object.keys(left).length > 0) await storage.setAlarm(now() + STEP_MS);
    },
  };
}
