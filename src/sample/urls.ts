/** Addresses of pictures. Kept apart from the sample data so the browser never downloads that. */
export const SAMPLE_IDS = ["sample-first", "sample-update"] as const;
export const isSampleId = (id: string): boolean => (SAMPLE_IDS as readonly string[]).includes(id);
export const pictureUrl = (auditId: string, hash: string): string => (isSampleId(auditId) ? `/sample/${hash}.jpg` : `/api/images/${hash}`);
export const photoUrl = (personId: string): string => (/^m\d$/.test(personId) ? `/sample/photo-${personId}.jpg` : `/api/people/${personId}/photo`);
