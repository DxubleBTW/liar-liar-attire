/**
 * A full audit with real Clothsy try-ons, started from the command line where the cost is shown and confirmed.
 * The audit id comes from the plan, so running the same command again carries on with the same audit,
 * and the ledger makes sure nothing already paid for is paid again.
 */
import { createHash } from "node:crypto";
import path from "node:path";
import { parseArgs } from "node:util";
import { PRODUCTS } from "@/catalog/products";
import { matrix, progress, verdictCounts } from "@/core/audit";
import type { Audit, Run } from "@/core/domain";
import { DRAWN_PEOPLE, FICTIONAL_PEOPLE, personInfo } from "@/core/people";
import type { CreditPurpose, TryOnRequest } from "@/server/contracts";
import { createEngine, newRuns, type NewAudit } from "@/server/engine";
import { garmentInput, titleOf } from "@/server/garments";
import { createPhotoSource } from "@/server/photos";
import { loadPhoto, POLL_MS } from "./first-live-test";
import { confirmSpend, costOf, describePerson, isPurpose, moneyLines, openSession, readPhotoSources, type ToolDeps } from "./live-session";
import { errorText, redacting, type Terminal } from "./terminal";

const USAGE = 'Usage: npm run live-check -- --products a,b --people p1,p2 --repeats 1 --purpose demo --name "..." [--organizers-approved=yes] [--go]';
/** How long one engine step works before we show progress and wait. */
const STEP_MS = 10_000;
const MAX_REPEATS = 3;
const KNOWN_PEOPLE = new Set([...FICTIONAL_PEOPLE, ...DRAWN_PEOPLE].map((p) => p.id));
/** Where the web app runs with npm run dev. */
export const APP_ADDRESS = "http://localhost:3000";

export interface LiveCheckPlan {
  name: string;
  productIds: string[];
  personIds: string[];
  repeats: number;
  purpose: CreditPurpose;
  go: boolean;
  approved: boolean;
}

class WrongInput extends Error {}

const list = (raw: string | undefined, what: string): string[] => {
  const items = (raw ?? "").split(",").map((s) => s.trim()).filter((s) => s !== "");
  if (items.length === 0) throw new WrongInput(`Give at least one ${what}.`);
  if (new Set(items).size !== items.length) throw new WrongInput(`Each ${what} may be named only once.`);
  return items;
};

export function parseLiveCheckArgs(args: readonly string[]): LiveCheckPlan {
  const { values } = parseArgs({
    args: [...args],
    options: {
      products: { type: "string" }, people: { type: "string" }, repeats: { type: "string" }, purpose: { type: "string" },
      name: { type: "string" }, go: { type: "boolean" }, "organizers-approved": { type: "string" },
    },
    strict: true,
    allowPositionals: false,
  });
  const productIds = list(values.products, "product");
  const unknownProduct = productIds.find((id) => !PRODUCTS.some((p) => p.id === id));
  if (unknownProduct) throw new WrongInput(`There is no product "${unknownProduct}". Choose from: ${PRODUCTS.map((p) => p.id).join(", ")}.`);
  const personIds = list(values.people, "person");
  const unknownPerson = personIds.find((id) => !KNOWN_PEOPLE.has(id));
  if (unknownPerson) throw new WrongInput(`There is no person "${unknownPerson}". Choose from: ${[...KNOWN_PEOPLE].join(", ")}.`);
  const repeatsText = values.repeats ?? "1";
  if (!/^\d+$/.test(repeatsText) || Number(repeatsText) < 1 || Number(repeatsText) > MAX_REPEATS) throw new WrongInput(`--repeats must be a whole number from 1 to ${MAX_REPEATS}.`);
  const purpose = values.purpose ?? "";
  if (!isPurpose(purpose)) throw new WrongInput("--purpose must be one of: first-test, calibration, demo, products, reserve.");
  const name = (values.name ?? "").trim();
  if (name.length === 0 || name.length > 120) throw new WrongInput("--name must be 1 to 120 characters.");
  return { name, productIds, personIds, repeats: Number(repeatsText), purpose, go: values.go === true, approved: values["organizers-approved"] === "yes" };
}

/** Same plan, same id: a second run finds the audit the first one started. */
export function liveAuditId(plan: Pick<LiveCheckPlan, "name" | "productIds" | "personIds" | "repeats">): string {
  const text = JSON.stringify(["v1", plan.name, plan.productIds, plan.personIds, plan.repeats]);
  return `live-${createHash("sha256").update(text).digest("hex").slice(0, 20)}`;
}

const waitingRuns = (audit: Audit): Run[] => audit.runs.filter((r) => r.state.status === "queued" || r.state.status === "running");

export async function runLiveCheck(args: readonly string[], deps: ToolDeps): Promise<number> {
  let plan: LiveCheckPlan;
  try {
    plan = parseLiveCheckArgs(args);
  } catch (error) {
    deps.terminal.err(errorText(error));
    deps.terminal.err(USAGE);
    return 2;
  }
  const session = openSession(deps);
  const term = redacting(deps.terminal, [session.settings.apiKey]);
  try {
    return await planAndRun(plan, deps, session, term);
  } catch (error) {
    term.err(`Stopped: ${errorText(error)}`);
    term.err("Run the same command again to carry on. Try-ons that already started will not be paid for twice.");
    return 1;
  }
}

async function planAndRun(plan: LiveCheckPlan, deps: ToolDeps, session: ReturnType<typeof openSession>, term: Terminal): Promise<number> {
  const photos = createPhotoSource({ uploads: null, assets: path.join(deps.cwd, "assets", "people") });
  const engine = createEngine({ store: session.store, photos, provider: () => session.provider(), purpose: plan.purpose, now: () => deps.clock.now() });
  const id = liveAuditId(plan);
  const input: NewAudit = { id, name: plan.name, mode: "live", productIds: plan.productIds, personIds: plan.personIds, repeats: plan.repeats };
  const existing = await engine.get(id);
  if (existing && existing.mode !== "live") throw new Error(`Audit ${id} exists but is not a live audit, so it was left alone.`);
  const toDo = existing ? waitingRuns(existing) : newRuns(input);
  const address = `${APP_ADDRESS}/audits/${id}`;

  term.out(`Live check with Clothsy: "${plan.name}"`);
  if (existing) {
    const p = progress(existing);
    term.out(`Carrying on with audit ${id}: ${p.done} of ${p.total} try-ons finished, ${p.failed} failed.`);
  } else {
    term.out("Nothing has been sent yet.");
  }
  if (existing && toDo.length === 0) {
    term.out("Nothing is left to do, so nothing will be sent.");
    report(existing, term, address);
    return progress(existing).failed > 0 ? 1 : 0;
  }

  const stoppers: string[] = [];
  const sources = await readPhotoSources(deps.cwd);
  term.out("");
  term.out("People:");
  const people = new Map<string, Awaited<ReturnType<typeof loadPhoto>>>();
  for (const personId of plan.personIds) {
    const photo = await loadPhoto(photos, personId);
    people.set(personId, photo);
    term.out(`  ${describePerson(personId, photo?.bytes ?? null, sources, stoppers)}`);
  }
  term.out("");
  term.out("Products:");
  for (const productId of plan.productIds) term.out(`  ${PRODUCTS.find((p) => p.id === productId)?.name ?? productId}: ${titleOf({ kind: "product", id: productId })}`);
  term.out(`Test shirt: "blocks", once per person. It is the ruler the products are measured with.`);
  term.out(`Repeats: ${plan.repeats} per product and person.`);
  term.out("");

  const requests: TryOnRequest[] = [];
  for (const run of toDo) {
    const person = people.get(run.personId);
    if (!person) continue;
    requests.push({ personId: run.personId, garment: run.garment, repeat: run.repeat, person, garmentImage: await garmentInput(run.garment), title: titleOf(run.garment), purpose: plan.purpose });
  }
  const cost = await costOf(requests, session.ledger);
  const approvalNeeded = plan.personIds.some((p) => personInfo(p).kind === "fictional");
  for (const line of await moneyLines({ cost, purpose: plan.purpose, settings: session.settings, ledger: session.ledger, approved: plan.approved, approvalNeeded, stoppers })) {
    term.out(line);
  }

  if (!plan.go) {
    if (stoppers.length > 0) {
      term.out("");
      term.out("Before this can be sent:");
      for (const s of stoppers) term.out(`  - ${s}`);
      return 1;
    }
    term.out("");
    term.out("Nothing was sent. Run again with --go to spend the credits.");
    return 0;
  }
  if (!(await confirmSpend(term, cost.toPay, stoppers))) return 1;

  if (!existing) await engine.create(input);
  // The web app has no live provider, so opening the page now would mark the waiting try-ons as failed.
  term.out(`Keep ${address} closed until this finishes.`);
  let audit = await engine.advance(id, STEP_MS);
  let shown = "";
  while (waitingRuns(audit).length > 0) {
    const p = progress(audit);
    const line = `${p.done} of ${p.total} try-ons finished, ${p.failed} failed.`;
    if (line !== shown) term.out(line);
    shown = line;
    await deps.clock.sleep(POLL_MS);
    audit = await engine.advance(id, STEP_MS);
  }
  report(audit, term, address);
  return progress(audit).failed > 0 ? 1 : 0;
}

function report(audit: Audit, term: Terminal, address: string): void {
  const p = progress(audit);
  const counts = verdictCounts(matrix(audit));
  term.out("");
  term.out(`${p.done} of ${p.total} try-ons finished, ${p.failed} failed.`);
  term.out(`Previews: ${counts.safe} safe to show, ${counts.warn} to show with a warning, ${counts.check} to check by hand.`);
  if (p.failed > 0) term.out("Some try-ons failed. The audit page says why for each one.");
  term.out(`Open the audit at ${address} (start the app with npm run dev first).`);
}
