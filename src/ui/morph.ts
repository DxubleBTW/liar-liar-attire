/** The same name on both pages makes a small picture grow into the page about it. */
export const morphName = (auditId: string, garment: string, personId: string): string => `try-${auditId}-${garment}-${personId}`;
