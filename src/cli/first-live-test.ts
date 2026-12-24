/**
 * The first paid test: three test-shirt designs on two fictional people, six credits in all.
 * Without --go it only shows the plan. With --go it shows the plan again and spends nothing until "yes" is typed.
 * Try-ons run one at a time. The ledger makes a second run reuse what the first one paid for.
 */
import { mkdir, writeFile } from "node:fs/promises";
import path from "node:path";
import { parseArgs } from "node:util";
import type { GarmentRef, Reading } from "@/core/domain";
import { personInfo } from "@/core/people";
import { compareDesigns, type DesignComparison, type DesignSample } from "@/core/shirt/compare";
import type { DesignId } from "@/core/shirt/design";
import type { ImageInput, TryOnProgress, TryOnRequest } from "@/server/contracts";
import { garmentInput, titleOf } from "@/server/garments";
import { measure } from "@/server/measure";
import { createPhotoSource } from "@/server/photos";
import {
  confirmSpend, costOf, describePerson, moneyLines, openSession, readPhotoSources, seconds, type ToolDeps,
} from "./live-session";
import { FALLBACK_ORDER, firstTestReport, type LostDesign, type PairResult } from "./report";
import { errorText, redacting, type Terminal } from "./terminal";

export const FIRST_TEST_DESIGNS: readonly DesignId[] = ["blocks", "grid", "stripes"];
export const FIRST_TEST_PEOPLE: readonly string[] = ["p1", "p3"];
const PURPOSE = "first-test";
/** Clothsy allows 60 polls a minute. One every 2 seconds keeps us well inside that. */
export const POLL_MS = 2_000;
/** The same bar compareDesigns uses to pick a design: under half the marks readable means the design cannot see a fib. */
const MIN_READABLE = 0.5;

const EXTENSION = { "image/jpeg": "jpg", "image/png": "png" } as const;

const USAGE = "Usage: npm run first-live-test -- [--organizers-approved=yes] [--go]";

export async function loadPhoto(photos: ReturnType<typeof createPhotoSource>, personId: string): Promise<ImageInput | null> {
  try {
    return await photos.photo(personId);
  } catch {
    return null;
  }
}

export async function runFirstLiveTest(args: readonly string[], deps: ToolDeps): Promise<number> {
  let options: { go: boolean; approved: boolean };
  try {
    const { values } = parseArgs({ args: [...args], options: { go: { type: "boolean" }, "organizers-approved": { type: "string" } }, strict: true, allowPositionals: false });
    options = { go: values.go === true, approved: values["organizers-approved"] === "yes" };
  } catch (error) {
    deps.terminal.err(errorText(error));
    deps.terminal.err(USAGE);
    return 2;
  }

  const session = openSession(deps);
  const term = redacting(deps.terminal, [session.settings.apiKey]);
  try {
    return await plan(options, deps, session, term);
  } catch (error) {
    term.err(`Stopped: ${errorText(error)}`);
    term.err("Run the same command again to carry on. Try-ons that already started will not be paid for twice.");
    return 1;
  }
}

async function plan(options: { go: boolean; approved: boolean }, deps: ToolDeps, session: ReturnType<typeof openSession>, term: Terminal): Promise<number> {
  const photos = createPhotoSource({ uploads: null, assets: path.join(deps.cwd, "assets", "people") });
  const sources = await readPhotoSources(deps.cwd);
  const stoppers: string[] = [];

  term.out("First live test with Clothsy");
  term.out("Nothing has been sent yet.");
  term.out("");
  term.out("Photos:");
  const people = new Map<string, ImageInput | null>();
  for (const id of FIRST_TEST_PEOPLE) {
    const photo = await loadPhoto(photos, id);
    people.set(id, photo);
    term.out(`  ${describePerson(id, photo?.bytes ?? null, sources, stoppers)}`);
  }
  term.out("");
  term.out("Garments:");
  for (const id of FIRST_TEST_DESIGNS) term.out(`  ${id}: ${titleOf(shirt(id), FIRST_TEST_PEOPLE[0])}`);
  term.out("");

  const pairs: { designId: DesignId; personId: string; request: TryOnRequest | null }[] = [];
  for (const designId of FIRST_TEST_DESIGNS) {
    for (const personId of FIRST_TEST_PEOPLE) {
      const garmentImage = await garmentInput(shirt(designId), personId);
      const person = people.get(personId) ?? null;
      const request: TryOnRequest | null = person
        ? { personId, garment: shirt(designId), repeat: 1, person, garmentImage, title: titleOf(shirt(designId), personId), purpose: PURPOSE }
        : null;
      pairs.push({ designId, personId, request });
    }
  }
  const requests = pairs.flatMap((p) => (p.request ? [p.request] : []));
  const cost = await costOf(requests, session.ledger);
  for (const line of await moneyLines({ cost, purpose: PURPOSE, settings: session.settings, ledger: session.ledger, approved: options.approved, approvalNeeded: true, stoppers })) {
    term.out(line);
  }

  if (!options.go) {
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

  return run(pairs, deps, session, term);
}

const shirt = (designId: DesignId): GarmentRef => ({ kind: "test-shirt", id: designId });

async function run(
  pairs: readonly { designId: DesignId; personId: string; request: TryOnRequest | null }[],
  deps: ToolDeps,
  session: ReturnType<typeof openSession>,
  term: Terminal,
): Promise<number> {
  const folder = path.join(session.settings.dataDir, "live", "first-test");
  await mkdir(folder, { recursive: true });
  const provider = session.provider();
  const results: PairResult[] = [];
  const photoFiles = new Map<string, string>();

  for (const [i, pair] of pairs.entries()) {
    const info = personInfo(pair.personId);
    term.out("");
    term.out(`Try-on ${i + 1} of ${pairs.length}: "${pair.designId}" shirt on ${info.name}`);
    const base = { designId: pair.designId, personId: pair.personId, personName: info.name, personLabel: info.label };
    const { request } = pair;
    if (!request) {
      results.push({ ...base, photoFile: null, outcome: { status: "failed", message: "The photo is missing." } });
      continue;
    }
    if (!photoFiles.has(pair.personId)) {
      const name = `photo-${pair.personId}.${EXTENSION[request.person.mime]}`;
      await writeFile(path.join(folder, name), request.person.bytes);
      photoFiles.set(pair.personId, name);
    }
    const photoFile = photoFiles.get(pair.personId) ?? null;

    let progress: TryOnProgress = await provider.start(request);
    const reused = progress.status === "finished" && progress.outcome.status === "success";
    if (progress.status === "pending") term.out("  Sent. Waiting for the result...");
    while (progress.status === "pending") {
      await deps.clock.sleep(POLL_MS);
      progress = await provider.check(progress.ticket);
    }
    const { outcome } = progress;
    if (outcome.status === "failed") {
      term.out(`  Failed: ${outcome.failure.message}`);
      results.push({ ...base, photoFile, outcome: { status: "failed", message: outcome.failure.message } });
      continue;
    }

    // The provider already stored the result; putting it again is free and makes sure it is there.
    await session.store.blobs.put(outcome.bytes, outcome.mime);
    const file = `${pair.designId}-${pair.personId}.${EXTENSION[outcome.mime]}`;
    await writeFile(path.join(folder, file), outcome.bytes);
    let reading: Reading | null = null;
    let measureProblem: string | null = null;
    try {
      reading = await measure(request.garment, outcome.bytes, request.person.bytes, null);
    } catch {
      measureProblem = "This picture could not be measured.";
    }
    const tryOnId = outcome.source.mode === "simulated" ? "simulated" : outcome.source.tryOnId;
    const capturedAt = outcome.source.mode === "simulated" ? deps.clock.now().toISOString() : outcome.source.capturedAt;
    term.out(`  ${reused ? "Already paid for in an earlier run, so the saved result was used." : `Done in ${seconds(outcome.latencyMs)}.`} Saved ${file}.`);
    if (measureProblem) term.out(`  ${measureProblem}`);
    results.push({ ...base, photoFile, outcome: { status: "done", file, tryOnId, capturedAt, latencyMs: outcome.latencyMs, reused, reading, measureProblem } });
  }

  const samples: DesignSample[] = results.flatMap((r) => (r.outcome.status === "done" && r.outcome.reading ? [{ designId: r.designId, personId: r.personId, reading: r.outcome.reading }] : []));
  const comparison = compareDesigns(samples);
  const lost = lostDesigns(comparison);
  const reportFile = path.join(folder, "report.html");
  await writeFile(reportFile, firstTestReport({ generatedAt: deps.clock.now().toISOString(), pairs: results, comparison, lost }));

  const done = results.filter((r) => r.outcome.status === "done").length;
  term.out("");
  term.out(`${done} of ${results.length} try-ons finished.`);
  term.out(comparison.best ? `Best design: "${comparison.best}". ${comparison.because}` : `No design came out usable. ${comparison.because}`);
  for (const l of lost) term.out(`The marks on "${l.designId}" did not survive: ${l.why}`);
  if (lost.length > 0) term.out(FALLBACK_ORDER);
  term.out(`Report: ${reportFile}`);
  if (done < results.length) {
    term.out("Some try-ons did not finish. Run the same command again to carry on. Finished try-ons will not be paid for again.");
    return 1;
  }
  return 0;
}

/** Designs whose marks were mostly out of sight, and designs with no measured picture at all. */
export function lostDesigns(comparison: DesignComparison): LostDesign[] {
  return FIRST_TEST_DESIGNS.flatMap((designId): LostDesign[] => {
    const score = comparison.ranking.find((s) => s.designId === designId);
    if (!score) return [{ designId, why: "no picture of it could be measured." }];
    if (score.readable >= MIN_READABLE) return [];
    return [{ designId, why: `only ${Math.round(score.readable * 100)} percent of its marks could still be read.` }];
  });
}
