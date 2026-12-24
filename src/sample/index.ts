/** The two audits that ship with the app, parsed once. Everything in them is simulated. Server only by size. */
import { AuditSchema, type Audit } from "@/core/domain";
import first from "./data/sample-first.json";
import update from "./data/sample-update.json";

export const SAMPLE_FIRST: Audit = AuditSchema.parse(first);
export const SAMPLE_UPDATE: Audit = AuditSchema.parse(update);
