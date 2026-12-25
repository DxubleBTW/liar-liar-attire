/**
 * Turns live checks for judges on or off on the public site. Only a person at a terminal can turn them on. The key
 * goes straight to Cloudflare as a secret: never on a command line, in a file or on the screen.
 */
import { randomInt } from "node:crypto";
import { JUDGE_DAILY_CREDITS } from "@/server/judge-checks";
import { redacting, type Terminal } from "./terminal";

/** Null deletes a secret. Returns false when Cloudflare did not take them. */
export type Upload = (secrets: Record<"CLOTHSY_API_KEY" | "LIVE_CHECK_CODE", string | null>) => boolean;

/** No letters or digits that look alike. */
const ALPHABET = "ABCDEFGHJKMNPQRSTUVWXYZ23456789";
const part = (): string => Array.from({ length: 4 }, () => ALPHABET[randomInt(ALPHABET.length)]).join("");
const newCode = (): string => [part(), part(), part(), part()].join("-");

export async function runLiveOn({ terminal, env, address, budget, upload }: { terminal: Terminal; env: Record<string, string | undefined>; address: string; budget: number; upload: Upload }): Promise<number> {
  const key = env.CLOTHSY_API_KEY?.trim() ?? "";
  const term = redacting(terminal, [key]);
  if (key === "") {
    term.err("No Clothsy key is set. Add CLOTHSY_API_KEY to .env.");
    return 1;
  }
  term.out(`This gives your Clothsy key to ${address}, so judges with a private code can start small live checks there.`);
  term.out("Nothing is spent now, and nobody can see the key.");
  term.out(`The site can never spend more than ${budget} credits in total, or ${JUDGE_DAILY_CREDITS} in one day.`);
  if (!term.interactive) {
    term.err("Stopped: a person at a terminal has to type yes. Nothing was sent.");
    return 1;
  }
  if ((await term.ask("Type yes to turn it on: ")).trim() !== "yes") {
    term.out("Stopped. Nothing was sent.");
    return 1;
  }
  const code = newCode();
  if (!upload({ CLOTHSY_API_KEY: key, LIVE_CHECK_CODE: code })) {
    term.err("Cloudflare did not take it, so nothing was turned on. If it asks you to sign in, run npx wrangler login and try again.");
    return 1;
  }
  term.out("");
  term.out("It is on. This is the link for judges. Anyone who has it can use the credits, so send it only to them:");
  term.out(`${address}/audits/new#code=${code}`);
  term.out("");
  term.out("Lost the link? Run this again. You get a new code and the old one stops working.");
  term.out("To turn it off: npm run live:off");
  return 0;
}

export function runLiveOff({ terminal, address, upload }: { terminal: Terminal; address: string; upload: Upload }): number {
  if (!upload({ CLOTHSY_API_KEY: null, LIVE_CHECK_CODE: null })) {
    terminal.err("Cloudflare did not do it, so live checks may still be on. Run it again, or delete the two secrets in the Cloudflare dashboard.");
    return 1;
  }
  terminal.out(`Off. The key is gone from ${address}. Finished checks stay.`);
  return 0;
}
