/** The audits that ship with the app, parsed once: two simulated ones and one with real Clothsy pictures. Server only by size. */
import { AuditSchema, type Audit } from "@/core/domain";
import first from "./data/sample-first.json";
import update from "./data/sample-update.json";
import real from "./data/clothsy-real.json";

export const SAMPLE_FIRST: Audit = AuditSchema.parse(first);
export const SAMPLE_UPDATE: Audit = AuditSchema.parse(update);
/** Try-ons we bought from Clothsy, read by today's checker. Built from the replay pack by `npm run build:sample`. */
export const REAL_CHECK: Audit = AuditSchema.parse(real);

export const BUILT_IN: readonly Audit[] = [SAMPLE_FIRST, SAMPLE_UPDATE, REAL_CHECK];
export const builtIn = (id: string): Audit | null => BUILT_IN.find((a) => a.id === id) ?? null;
