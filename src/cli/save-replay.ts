/**
 * Copies a finished live audit into the replay pack, so its real Clothsy results can be played back
 * with no key and no credit. Picture bytes are copied unchanged.
 */
import { randomBytes } from "node:crypto";
import { mkdir, readFile, rename, rm, writeFile } from "node:fs/promises";
import path from "node:path";
import { AuditSchema, isDone } from "@/core/domain";
import { roundOfAuditId } from "@/core/recheck";
import { createLedger } from "@/server/ledger";
import { garmentInput, titleOf } from "@/server/garments";
import { createPhotoSource } from "@/server/photos";
import { requestKey } from "@/server/providers/request-key";
import { readReplayIndex, REPLAY_INDEX_FILE, replayFileName, type ReplayPackEntry } from "@/server/replay-pack";
import { createFileStore } from "@/server/store/file-store";
import { isName, sha256Hex } from "@/server/store/memory-store";
import { loadPhoto } from "./first-live-test";
import { readSettings } from "./live-session";
import { errorText, type Terminal } from "./terminal";

export interface SaveReplayDeps {
  terminal: Terminal;
  env: Record<string, string | undefined>;
  cwd: string;
  /** The replay pack folder, normally assets/replay. */
  folder: string;
}

const USAGE = "Usage: npm run save-replay -- <auditId>";

export const replayFolder = (cwd: string): string => path.join(cwd, "assets", "replay");

/** Temp file in the same folder, then rename, so a reader never sees half a file. */
async function writeAtomic(file: string, data: Uint8Array | string): Promise<void> {
  const temp = `${file}.${randomBytes(6).toString("hex")}.tmp`;
  try {
    await writeFile(temp, data);
    await rename(temp, file);
  } catch (error) {
    await rm(temp, { force: true });
    throw error;
  }
}

async function sameBytes(file: string, bytes: Uint8Array): Promise<boolean> {
  try {
    return sha256Hex(new Uint8Array(await readFile(file))) === sha256Hex(bytes);
  } catch {
    return false;
  }
}

export async function runSaveReplay(args: readonly string[], deps: SaveReplayDeps): Promise<number> {
  const term = deps.terminal;
  const [auditId, ...extra] = args;
  if (auditId === undefined || extra.length > 0 || !(AuditSchema.shape.id.safeParse(auditId).success && isName(auditId))) {
    term.err(USAGE);
    return 2;
  }
  try {
    return await save(auditId, deps);
  } catch (error) {
    term.err(`Stopped: ${errorText(error)}`);
    return 1;
  }
}

async function save(auditId: string, deps: SaveReplayDeps): Promise<number> {
  const term = deps.terminal;
  const settings = readSettings(deps.env, deps.cwd);
  const store = createFileStore(settings.dataDir);
  const raw = await store.records.read("audits", auditId);
  if (raw === null) {
    term.err(`There is no audit ${auditId} in ${settings.dataDir}.`);
    return 1;
  }
  const audit = AuditSchema.parse(raw);
  if (audit.mode !== "live") {
    term.err(`Audit ${auditId} is ${audit.mode}, not live. Only real Clothsy results go into the replay pack.`);
    return 1;
  }
  // Replay looks pictures up by round 1 keys, so a later round's pictures could never be played back.
  const round = roundOfAuditId(auditId);
  if (round > 1) {
    term.err(`Audit ${auditId} is round ${round} of a recheck. The replay pack only plays back round 1, so nothing was saved.`);
    return 1;
  }

  // Read only: the budget does not matter for looking things up.
  const ledger = createLedger(store.records, { budget: 0 });
  const photos = createPhotoSource({ uploads: null, assets: path.join(deps.cwd, "assets", "people") });
  const folder = deps.folder;
  await mkdir(folder, { recursive: true });
  const index = await readReplayIndex(folder);
  const entries = new Map(index.entries.map((e) => [e.requestKey, e]));

  let saved = 0;
  let skipped = 0;
  for (const run of audit.runs.filter(isDone)) {
    const { source } = run.state;
    const label = `${run.garment.id} on ${run.personId}, try ${run.repeat}`;
    if (source.mode !== "live") {
      skipped++;
      continue;
    }
    const blob = await store.blobs.get(run.state.image);
    const photo = await loadPhoto(photos, run.personId);
    if (!blob || !photo) {
      term.err(`Skipped ${label}: its ${blob ? "photo" : "picture"} is missing.`);
      skipped++;
      continue;
    }
    const key = requestKey({ personId: run.personId, garment: run.garment, repeat: run.repeat, person: photo, garmentImage: await garmentInput(run.garment, audit.shirt.version), title: titleOf(run.garment, audit.shirt.version), purpose: "demo" });
    // The ledger holds the key that was really paid for. If today's photo or garment picture gives another key, a replay would never match.
    const paid = await ledger.findByTryOn(source.tryOnId);
    if (paid && paid.key !== key) {
      term.err(`Skipped ${label}: the photo or garment picture changed since it was made, so it could never be played back.`);
      skipped++;
      continue;
    }
    const file = replayFileName(run.state.image, blob.mime);
    const target = path.join(folder, file);
    if (!(await sameBytes(target, blob.bytes))) await writeAtomic(target, blob.bytes);
    const entry: ReplayPackEntry = {
      requestKey: key, tryOnId: source.tryOnId, capturedAt: source.capturedAt, latencyMs: run.state.latencyMs, mime: blob.mime, file,
      garment: run.garment, personId: run.personId, repeat: run.repeat, shirtVersion: audit.shirt.version,
    };
    entries.set(key, entry);
    saved++;
  }

  await writeAtomic(path.join(folder, REPLAY_INDEX_FILE), `${JSON.stringify({ version: 1, entries: [...entries.values()] }, null, 2)}\n`);
  const notDone = audit.runs.length - audit.runs.filter(isDone).length;
  term.out(`Saved ${saved} try-ons from audit ${auditId} into ${folder}.`);
  if (skipped > 0) term.out(`${skipped} were skipped.`);
  if (notDone > 0) term.out(`${notDone} try-ons in the audit had no finished picture, so there was nothing to save for them.`);
  return 0;
}
