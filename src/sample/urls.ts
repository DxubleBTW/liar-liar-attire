/** Addresses of pictures. Kept apart from the sample data so the browser never downloads that. */
export const BUILT_IN_IDS = ["sample-first", "sample-update", "clothsy-real"] as const;
/** True for audits that ship with the app. They are read-only, so decisions on them stay in the browser. */
export const isBuiltIn = (id: string): boolean => (BUILT_IN_IDS as readonly string[]).includes(id);
export const pictureUrl = (auditId: string, hash: string): string => (isBuiltIn(auditId) ? `/sample/${hash}.jpg` : `/api/images/${hash}`);
export const photoUrl = (personId: string): string => (/^m\d$/.test(personId) ? `/sample/photo-${personId}.jpg` : `/api/people/${personId}/photo`);
