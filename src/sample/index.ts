/** The two audits that ship with the app, parsed once. Everything in them is simulated. */
import { AuditSchema, type Audit } from "@/core/domain";
import first from "./data/sample-first.json";
import update from "./data/sample-update.json";

export const SAMPLE_FIRST: Audit = AuditSchema.parse(first);
export const SAMPLE_UPDATE: Audit = AuditSchema.parse(update);
export const SAMPLE_ID = SAMPLE_UPDATE.id;
export const isSample = (id: string): boolean => id === SAMPLE_FIRST.id || id === SAMPLE_UPDATE.id;
/** Where a page finds a result picture. */
export const pictureUrl = (auditId: string, hash: string): string => (isSample(auditId) ? `/sample/${hash}.jpg` : `/api/images/${hash}`);
export const photoUrl = (personId: string): string => (/^m\d$/.test(personId) ? `/sample/photo-${personId}.jpg` : `/api/people/${personId}/photo`);
