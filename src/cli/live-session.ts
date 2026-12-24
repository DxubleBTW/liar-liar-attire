/**
 * What both paid tools share: reading the settings, building the ledger and the live provider, describing the
 * people, working out the cost, and the one question that lets credits be spent.
 */
import { readFile } from "node:fs/promises";
import path from "node:path";
import type { Clothsy } from "clothsy-ai";
import { z } from "zod";
import { personInfo } from "@/core/people";
import { CREDIT_PLAN, type CreditLedger, type CreditPurpose, type TryOnProvider } from "@/server/contracts";
import { resultHostsOf } from "@/server/app";
import { createLedger } from "@/server/ledger";
import type { fetchImage } from "@/server/net/safe-fetch";
import { createClothsyClient, createLiveProvider } from "@/server/providers/live";
import { requestKey, type RoundedRequest } from "@/server/providers/request-key";
import { createFileStore } from "@/server/store/file-store";
import { sha256Hex, type Store } from "@/server/store/memory-store";
import type { Clock, Terminal } from "./terminal";

export interface LiveSettings {
  /** Empty when not set. Never printed. */
  apiKey: string;
  /** LIVE_TRYON_ENABLED is exactly "yes". */
  switchedOn: boolean;
  /** LIVE_CREDIT_BUDGET as a whole number, or null when missing or not a whole number. */
  budget: number | null;
  dataDir: string;
}

export function readSettings(env: Record<string, string | undefined>, cwd: string): LiveSettings {
  const budgetText = env.LIVE_CREDIT_BUDGET?.trim() ?? "";
  return {
    apiKey: env.CLOTHSY_API_KEY?.trim() ?? "",
    switchedOn: env.LIVE_TRYON_ENABLED === "yes",
    budget: /^\d+$/.test(budgetText) ? Number(budgetText) : null,
    dataDir: env.DATA_DIR || path.join(cwd, ".data"),
  };
}

/** How a tool reaches Clothsy. Tests pass a client with a fake fetch and a fake download. */
export interface LiveWiring {
  makeClient(apiKey: string): Clothsy;
  resultHosts: readonly string[];
  fetchResult?: typeof fetchImage;
}

export const realWiring = (env: Record<string, string | undefined>): LiveWiring => ({
  makeClient: (apiKey) => createClothsyClient(apiKey),
  // Same host list as the web app, so both download results from the same places.
  resultHosts: resultHostsOf(env.CLOTHSY_RESULT_HOSTS),
});

/** Everything a tool run needs from outside. */
export interface ToolDeps {
  terminal: Terminal;
  clock: Clock;
  env: Record<string, string | undefined>;
  cwd: string;
  wiring: LiveWiring;
}

export interface Session {
  settings: LiveSettings;
  store: Store;
  ledger: CreditLedger;
  /** Built on first use, so nothing touches the key until a paid step needs it. Throws when there is no key. */
  provider(): TryOnProvider;
}

export function openSession(deps: ToolDeps): Session {
  const settings = readSettings(deps.env, deps.cwd);
  const store = createFileStore(settings.dataDir);
  const now = (): Date => deps.clock.now();
  // Without a budget the ledger allows nothing, which is what we want.
  const ledger = createLedger(store.records, { budget: settings.budget ?? 0, now });
  let provider: TryOnProvider | undefined;
  return {
    settings,
    store,
    ledger,
    provider() {
      if (settings.apiKey === "") throw new Error("No Clothsy key is set.");
      provider ??= createLiveProvider({
        client: deps.wiring.makeClient(settings.apiKey),
        ledger,
        blobs: store.blobs,
        resultHosts: deps.wiring.resultHosts,
        now,
        ...(deps.wiring.fetchResult ? { fetchResult: deps.wiring.fetchResult } : {}),
      });
      return provider;
    },
  };
}

// ------------------------------------------------------------------ people
const SourceSchema = z.object({
  id: z.string(),
  file: z.string(),
  tool: z.string(),
  createdAt: z.string(),
  label: z.string(),
  sha256: z.string(),
});
type PhotoSourceLine = z.infer<typeof SourceSchema>;

export async function readPhotoSources(cwd: string): Promise<PhotoSourceLine[]> {
  const text = await readFile(path.join(cwd, "assets", "people", "sources.json"), "utf8");
  return z.array(SourceSchema).parse(JSON.parse(text));
}

/** One line per person: who they are and where the photo came from. Adds a stopper when the photo is not the recorded one. */
export function describePerson(personId: string, bytes: Uint8Array | null, sources: readonly PhotoSourceLine[], stoppers: string[]): string {
  const info = personInfo(personId);
  if (info.kind === "upload") return `${info.name} (${personId}): a real person.`;
  if (info.kind !== "fictional") return `${info.name} (${personId}): ${info.label}, drawn by this app.`;
  const source = sources.find((s) => s.id === personId);
  if (!source) {
    stoppers.push(`The photo of ${info.name} is not listed in assets/people/sources.json.`);
    return `${info.name} (${personId}): no source recorded.`;
  }
  if (bytes === null) stoppers.push(`The photo ${source.file} is missing.`);
  else if (sha256Hex(bytes) !== source.sha256) stoppers.push(`The photo ${source.file} is not the one recorded in sources.json.`);
  return `${info.name} (${personId}): ${source.file}. ${source.label}, made with ${source.tool} on ${source.createdAt.slice(0, 10)}.`;
}

// ------------------------------------------------------------------ cost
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
export async function costOf(requests: readonly RoundedRequest[], ledger: CreditLedger): Promise<Cost> {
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

export interface Reuse {
  /** Try-ons in the plan that get a saved picture instead of a new one. */
  count: number;
  /** When the oldest of those pictures was made, or null when none is reused. */
  oldest: string | null;
}

/** Saved pictures the plan will reuse, so the plan can say how old that evidence is. */
export async function reuseOf(requests: readonly RoundedRequest[], ledger: CreditLedger): Promise<Reuse> {
  let count = 0;
  let oldest: string | null = null;
  for (const key of new Set(requests.map(requestKey))) {
    const entry = await ledger.find(key);
    if (entry?.state !== "spent" || !entry.result) continue;
    count++;
    if (oldest === null || Date.parse(entry.result.capturedAt) < Date.parse(oldest)) oldest = entry.result.capturedAt;
  }
  return { count, oldest };
}

const credits = (n: number): string => `${n} ${n === 1 ? "credit" : "credits"}`;

/** The lines every paid plan shows, and the reasons it may not go ahead. */
export async function moneyLines(input: {
  cost: Cost;
  purpose: CreditPurpose;
  settings: LiveSettings;
  ledger: CreditLedger;
  approved: boolean;
  approvalNeeded: boolean;
  stoppers: string[];
}): Promise<string[]> {
  const { cost, purpose, settings, ledger, stoppers } = input;
  const summary = await ledger.summary();
  const mine = summary.byPurpose[purpose];
  const lines: string[] = [];

  const paid = cost.total - cost.toPay;
  if (cost.toPay === 0) lines.push(`Cost: 0 credits. All ${cost.total} try-ons are already paid for, so nothing will be spent.`);
  else if (paid === 0) lines.push(`Cost: ${credits(cost.toPay)} for ${cost.total} try-ons.`);
  else lines.push(`Cost: ${credits(cost.toPay)}. ${paid} of the ${cost.total} try-ons are already paid for and will not be paid again.`);
  if (cost.unsure > 0) lines.push(`${cost.unsure} of these may already be paid. If so, Clothsy charges nothing more.`);
  if (settings.budget === null) {
    lines.push(`Credits: no budget is set, so nothing can be spent.`);
    stoppers.push("No credit budget is set. Add LIVE_CREDIT_BUDGET=100 to the environment.");
  } else {
    lines.push(`Credits: ${summary.used} of ${summary.budget} used, ${summary.left} left. For "${purpose}": ${mine.used} of ${mine.planned} used.`);
    // Unsure try-ons are already counted as used, so only the rest must still fit in the budget.
    const needed = cost.toPay - cost.unsure;
    const purposeLeft = Math.max(0, mine.planned - mine.used);
    if (needed > purposeLeft) stoppers.push(`This needs ${credits(needed)} but only ${purposeLeft} are left for "${purpose}".`);
    else if (needed > summary.left) stoppers.push(`This needs ${credits(needed)} but only ${summary.left} are left in total.`);
  }
  const hasKey = settings.apiKey !== "";
  lines.push(`Clothsy key present: ${hasKey ? "yes" : "no"}`);
  if (!hasKey) stoppers.push("No Clothsy key is set. Add CLOTHSY_API_KEY to the environment.");
  lines.push(`Live try-ons switched on: ${settings.switchedOn ? "yes" : "no"}`);
  if (!settings.switchedOn) stoppers.push("Live try-ons are switched off. Set LIVE_TRYON_ENABLED=yes to switch them on.");
  if (input.approvalNeeded) {
    lines.push(`Organizer approval: ${input.approved ? "confirmed with --organizers-approved=yes" : NOT_CONFIRMED}`);
    if (!input.approved) stoppers.push("Run again with --organizers-approved=yes once the organizers have said yes.");
  }
  return lines;
}

export const NOT_CONFIRMED = "Not confirmed: ask the organizers whether AI-generated people may be sent";

/**
 * The only way to spend: no stoppers, a person at a terminal, and "yes" typed by hand. Returns true to go on.
 * There is deliberately no flag that skips the question. When nothing can be charged there is nothing to ask.
 */
export async function confirmSpend(terminal: Terminal, cost: Cost, stoppers: readonly string[]): Promise<boolean> {
  if (stoppers.length > 0) {
    terminal.out("");
    terminal.out("Stopped before spending anything:");
    for (const s of stoppers) terminal.out(`  - ${s}`);
    return false;
  }
  if (cost.toPay === 0) {
    terminal.out("");
    terminal.out("Nothing will be spent, so there is nothing to confirm.");
    return true;
  }
  if (!terminal.interactive) {
    terminal.out("");
    terminal.out("Stopped: spending credits needs a person at a terminal to type yes. Nothing was spent.");
    return false;
  }
  terminal.out("");
  const answer = await terminal.ask(`Type yes to spend ${cost.unsure > 0 ? "up to " : ""}${credits(cost.toPay)}: `);
  if (answer.trim() !== "yes") {
    terminal.out("Stopped. Nothing was spent.");
    return false;
  }
  return true;
}

export const isPurpose = (value: string): value is CreditPurpose => Object.hasOwn(CREDIT_PLAN, value);

/** Seconds with one decimal, for try-on times. */
export const seconds = (ms: number): string => `${(ms / 1000).toFixed(1)} s`;

/** "2026-12-24 15:04:05 UTC". The same on every machine, whatever its time zone. */
export const dateTime = (iso: string): string => `${iso.slice(0, 10)} ${iso.slice(11, 19)} UTC`;
