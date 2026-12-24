/**
 * A full audit with real Clothsy try-ons, started from the command line where the cost is shown and confirmed.
 * The audit id comes from the plan, so running the same command again carries on with the same audit,
 * and the ledger makes sure nothing already paid for is paid again.
 */
import { createHash } from "node:crypto";
import { readFile } from "node:fs/promises";
import path from "node:path";
import { parseArgs } from "node:util";
import { PRODUCTS } from "@/catalog/products";
import { matrix, progress, verdictCounts } from "@/core/audit";
import { AuditSchema, type Audit, type Failure, type Run } from "@/core/domain";
import { DRAWN_PEOPLE, FICTIONAL_PEOPLE, OWN_PHOTO, personInfo } from "@/core/people";
import { MAX_ROUND } from "@/core/recheck";
import { createAuditKeys } from "@/server/audit-keys";
import type { CreditPurpose } from "@/server/contracts";
import { createEngine, newRuns, type Engine, type NewAudit } from "@/server/engine";
import { garmentInput, titleOf } from "@/server/garments";
import { createPhotoSource, keepOwnPhoto, ownPhotoFolder } from "@/server/photos";
import { ImageProblem, prepareUpload } from "@/server/images/prepare";
import type { RoundedRequest } from "@/server/providers/request-key";
import { loadPhoto } from "./first-live-test";
import { confirmSpend, costOf, dateTime, describePerson, isPurpose, moneyLines, openSession, readPhotoSources, reuseOf, type ToolDeps } from "./live-session";
import { createPollPacer, pollGap } from "./poll-pace";
import { errorText, redacting, type Terminal } from "./terminal";

const USAGE =
  'Usage: npm run live-check -- --products a,b --people p1,p2 [--photo me=C:\\photos\\me.jpg --photo-consent=yes] --repeats 1 --purpose demo --name "..." [--round 2 --baseline <audit id>] [--organizers-approved=yes] [--go]';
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
  /** 1 for the first check. Each later round buys every picture again. */
  round: number;
  /** The live audit this one is compared with, or null. */
  baselineId: string | null;
  go: boolean;
  approved: boolean;
  /** Photos of real people, by person id. */
  photos: { personId: string; file: string }[];
  /** The person in each photo is an adult who agreed, and the photo may be used. */
  consent: boolean;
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
      name: { type: "string" }, round: { type: "string" }, baseline: { type: "string" }, go: { type: "boolean" }, "organizers-approved": { type: "string" },
      photo: { type: "string", multiple: true }, "photo-consent": { type: "string" },
    },
    strict: true,
    allowPositionals: false,
  });
  const productIds = list(values.products, "product");
  const unknownProduct = productIds.find((id) => !PRODUCTS.some((p) => p.id === id));
  if (unknownProduct) throw new WrongInput(`There is no product "${unknownProduct}". Choose from: ${PRODUCTS.map((p) => p.id).join(", ")}.`);
  const photos = (values.photo ?? []).map((text) => {
    const [name, ...rest] = text.split("=");
    const [personId, file] = [`own-${name}`, rest.join("=")];
    if (!OWN_PHOTO.test(personId) || file === "") throw new WrongInput("Write each photo as --photo name=path. The name is up to 20 small letters or digits, such as me.");
    return { personId, file };
  });
  if (new Set(photos.map((p) => p.personId)).size !== photos.length) throw new WrongInput("Give each photo its own name.");
  const listed = values.people === undefined && photos.length > 0 ? [] : list(values.people, "person");
  const personIds = [...listed, ...photos.map((p) => p.personId)];
  const unknownPerson = listed.find((id) => !KNOWN_PEOPLE.has(id));
  if (unknownPerson) throw new WrongInput(`There is no person "${unknownPerson}". Choose from: ${[...KNOWN_PEOPLE].join(", ")}.`);
  const repeatsText = values.repeats ?? "1";
  if (!/^\d+$/.test(repeatsText) || Number(repeatsText) < 1 || Number(repeatsText) > MAX_REPEATS) throw new WrongInput(`--repeats must be a whole number from 1 to ${MAX_REPEATS}.`);
  const purpose = values.purpose ?? "";
  if (!isPurpose(purpose)) throw new WrongInput("--purpose must be one of: first-test, calibration, demo, products, reserve.");
  const name = (values.name ?? "").trim();
  if (name.length === 0 || name.length > 120) throw new WrongInput("--name must be 1 to 120 characters.");
  const roundText = values.round ?? "1";
  if (!/^\d+$/.test(roundText) || Number(roundText) < 1 || Number(roundText) > MAX_ROUND) throw new WrongInput(`--round must be a whole number from 1 to ${MAX_ROUND}.`);
  const baselineId = values.baseline?.trim() ?? null;
  if (baselineId !== null && !AuditSchema.shape.id.safeParse(baselineId).success) throw new WrongInput("--baseline must be the id of an audit, such as live-8a430b726488f2557533.");
  return {
    name, productIds, personIds, repeats: Number(repeatsText), purpose, round: Number(roundText), baselineId,
    go: values.go === true, approved: values["organizers-approved"] === "yes",
    photos, consent: values["photo-consent"] === "yes",
  };
}

/** Same plan, same id: a second run finds the audit the first one started. */
export function liveAuditId(plan: Pick<LiveCheckPlan, "name" | "productIds" | "personIds" | "repeats"> & { round?: number }): string {
  const text = JSON.stringify(["v1", plan.name, plan.productIds, plan.personIds, plan.repeats]);
  const id = `live-${createHash("sha256").update(text).digest("hex").slice(0, 20)}`;
  const round = plan.round ?? 1;
  // Round 1 keeps the id it always had, so audits started before rounds existed are still found.
  return round > 1 ? `${id}-r${round}` : id;
}

const waitingRuns = (audit: Audit): Run[] => audit.runs.filter((r) => r.state.status === "queued" || r.state.status === "running");
const runningCount = (audit: Audit): number => audit.runs.filter((r) => r.state.status === "running").length;
const failureOf = (run: Run): Failure | null => (run.state.status === "failed" ? run.state.failure : null);

/** "Harbor Stripe Tee on Person A, try 1", so a shop worker knows which try-on is meant. */
function runLabel(run: Run): string {
  const garment =
    run.garment.kind === "product" ? (PRODUCTS.find((p) => p.id === run.garment.id)?.name ?? run.garment.id)
    : run.garment.kind === "test-shirt" ? `"${run.garment.id}" test shirt`
    : "plain control shirt";
  return `${garment} on ${personInfo(run.personId).name}, try ${run.repeat}`;
}

/** Copies the photos of real people next to the saved results, without location data. Returns what is wrong, or null. */
async function keepPhotos(plan: LiveCheckPlan, folder: string): Promise<string | null> {
  for (const { personId, file } of plan.photos) {
    let bytes: Uint8Array;
    try {
      bytes = new Uint8Array(await readFile(file));
    } catch {
      return `The photo ${file} could not be read. Check the path.`;
    }
    try {
      const prepared = await prepareUpload(bytes);
      if (!(await keepOwnPhoto(folder, personId, prepared.bytes))) return `There is already another photo called "${personId.slice(4)}". Give this one a new name, such as ${personId.slice(4)}2.`;
    } catch (error) {
      if (error instanceof ImageProblem) return `${path.basename(file)}: ${error.message}`;
      throw error;
    }
  }
  return null;
}

/** Why the baseline cannot be used, or null when it can. */
async function baselineProblem(engine: Engine, baselineId: string, ownId: string): Promise<string | null> {
  if (baselineId === ownId) return "An audit cannot be compared with itself.";
  const baseline = await engine.get(baselineId);
  if (!baseline) return `There is no audit ${baselineId} to compare with.`;
  if (baseline.mode !== "live") return `Audit ${baselineId} is ${baseline.mode}. A recheck can only be compared with a live audit.`;
  return null;
}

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
  const own = ownPhotoFolder(session.settings.dataDir);
  const photoError = await keepPhotos(plan, own);
  if (photoError) {
    term.err(photoError);
    return 2;
  }
  const photos = createPhotoSource({ uploads: null, assets: path.join(deps.cwd, "assets", "people"), own });
  const engine = createEngine({ store: session.store, photos, provider: () => session.provider(), purpose: plan.purpose, now: () => deps.clock.now(), round: plan.round });
  const id = liveAuditId(plan);
  const input: NewAudit = { id, name: plan.name, mode: "live", productIds: plan.productIds, personIds: plan.personIds, repeats: plan.repeats, baselineId: plan.baselineId };
  const existing = await engine.get(id);
  if (existing && existing.mode !== "live") throw new Error(`Audit ${id} exists but is not a live audit, so it was left alone.`);
  const baselineError = plan.baselineId === null ? null : await baselineProblem(engine, plan.baselineId, id);
  if (baselineError) {
    term.err(baselineError);
    return 2;
  }
  if (existing && existing.baselineId !== plan.baselineId) {
    term.err(`Audit ${id} was started ${existing.baselineId === null ? "without --baseline" : `with --baseline ${existing.baselineId}`}. Run it the same way to carry on.`);
    return 2;
  }
  const failedRuns = existing ? existing.runs.filter((r) => failureOf(r) !== null) : [];
  // Retryable failures cost nothing to resume when paid, and a new attempt when refunded. Both are in the price below.
  const retryable = failedRuns.filter((r) => failureOf(r)?.retryable === true);
  const stuck = failedRuns.filter((r) => failureOf(r)?.retryable === false);
  const toDo = existing ? [...waitingRuns(existing), ...retryable] : newRuns(input);
  const address = `${APP_ADDRESS}/audits/${id}`;
  // Anyone with the address can read the audit. Deciding needs a key, which this link hands to one browser.
  const unlock = async (): Promise<string> => `${APP_ADDRESS}/api/audits/${id}/unlock?key=${await createAuditKeys(session.store.records).issueLink(id)}`;

  term.out(`Live check with Clothsy: "${plan.name}"`);
  if (plan.round > 1) term.out(`Round ${plan.round} buys every picture again, so you can see what changed since round ${plan.round - 1}.`);
  if (plan.baselineId !== null) term.out(`Compared with audit ${plan.baselineId}.`);
  if (existing) {
    const p = progress(existing);
    term.out(`Carrying on with audit ${id}: ${p.done} of ${p.total} try-ons finished, ${p.failed} failed.`);
    if (retryable.length > 0) term.out(`${retryable.length} failed ${retryable.length === 1 ? "try-on" : "try-ons"} can be tried again, so ${retryable.length === 1 ? "it is" : "they are"} back in the plan.`);
    if (stuck.length > 0) {
      term.out("These try-ons failed and cannot be tried again:");
      for (const run of stuck) term.out(`  ${runLabel(run)}: ${failureOf(run)?.message ?? ""}`);
    }
  } else {
    term.out("Nothing has been sent yet.");
  }
  if (existing && toDo.length === 0) {
    term.out("Nothing is left to do, so nothing will be sent.");
    report(existing, term, address, await unlock());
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
  if (plan.photos.length > 0) {
    term.out(`  Copies without location data are kept in ${own}. Delete them there. Clothsy keeps what it is sent for up to 35 days.`);
    if (!plan.consent) stoppers.push("Add --photo-consent=yes if each photo shows an adult who agreed to this try-on, and you may use the photo.");
  }
  term.out("");
  term.out("Products:");
  for (const productId of plan.productIds) term.out(`  ${PRODUCTS.find((p) => p.id === productId)?.name ?? productId}: ${titleOf({ kind: "product", id: productId })}`);
  term.out(`Test shirt: "blocks", once per person. It is the ruler the products are measured with.`);
  term.out(`Repeats: ${plan.repeats} per product and person.`);
  term.out("");

  const requests: RoundedRequest[] = [];
  for (const run of toDo) {
    const person = people.get(run.personId);
    if (!person) continue;
    requests.push({
      personId: run.personId, garment: run.garment, repeat: run.repeat, person, garmentImage: await garmentInput(run.garment, run.personId), title: titleOf(run.garment, run.personId), purpose: plan.purpose, round: plan.round,
    });
  }
  const cost = await costOf(requests, session.ledger);
  const approvalNeeded = plan.personIds.some((p) => personInfo(p).kind === "fictional");
  for (const line of await moneyLines({ cost, purpose: plan.purpose, settings: session.settings, ledger: session.ledger, approved: plan.approved, approvalNeeded, stoppers })) {
    term.out(line);
  }
  // Old pictures must never pass for new evidence: say how many there are and how old the oldest is.
  const reuse = await reuseOf(requests, session.ledger);
  if (reuse.count > 0 && reuse.oldest !== null) {
    term.out(`${reuse.count} of the ${cost.total} pictures are reused from earlier checks. The oldest was made on ${dateTime(reuse.oldest)}.`);
    term.out(`To buy every picture again, run with --round ${plan.round + 1}.`);
  }

  if (!plan.go) {
    if (stoppers.length > 0) {
      term.out("");
      term.out("Before this can be sent:");
      for (const s of stoppers) term.out(`  - ${s}`);
      return 1;
    }
    term.out("");
    term.out(cost.toPay === 0 ? "Nothing was sent. Run again with --go to carry on. Nothing will be spent." : "Nothing was sent. Run again with --go to spend the credits.");
    return 0;
  }
  if (!(await confirmSpend(term, cost, stoppers))) return 1;

  if (!existing) await engine.create(input);
  // Only after the yes: a failed run back in the queue is work the person agreed to pay for.
  for (const run of retryable) await engine.retry(id, run.id);
  term.out(`You can watch it at ${address} while this runs.`);
  // Clothsy counts polls for the whole account. Each advance polls every running try-on once.
  const pacer = createPollPacer(deps.clock);
  const before = await engine.get(id);
  await pacer.room(before ? runningCount(before) : 0);
  let audit = await engine.advance(id, STEP_MS);
  let shown = "";
  while (waitingRuns(audit).length > 0) {
    const p = progress(audit);
    const line = `${p.done} of ${p.total} try-ons finished, ${p.failed} failed.`;
    if (line !== shown) term.out(line);
    shown = line;
    const running = runningCount(audit);
    await deps.clock.sleep(pollGap(running));
    await pacer.room(running);
    audit = await engine.advance(id, STEP_MS);
  }
  report(audit, term, address, await unlock());
  return progress(audit).failed > 0 ? 1 : 0;
}

function report(audit: Audit, term: Terminal, address: string, unlock: string): void {
  const p = progress(audit);
  const counts = verdictCounts(matrix(audit));
  term.out("");
  term.out(`${p.done} of ${p.total} try-ons finished, ${p.failed} failed.`);
  term.out(`Previews: ${counts.safe} safe to show, ${counts.warn} to show with a warning, ${counts.check} to check by hand.`);
  if (p.failed > 0) term.out("Some try-ons failed. The audit page says why for each one.");
  term.out(`Open the audit at ${address} (start the app with npm run dev first).`);
  term.out(`To decide in your own browser, open this link once and keep it to yourself: ${unlock}`);
}
