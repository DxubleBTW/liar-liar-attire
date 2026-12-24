/** Loads an audit for a page, from the shipped sample or from storage. Server only. */
import "server-only";
import { cookies } from "next/headers";
import { cache } from "react";
import type { Audit } from "@/core/domain";
import { SAMPLE_FIRST, SAMPLE_UPDATE } from "@/sample";
import { getApp } from "@/server/app-instance";

const SAMPLES: Record<string, Audit> = { [SAMPLE_FIRST.id]: SAMPLE_FIRST, [SAMPLE_UPDATE.id]: SAMPLE_UPDATE };

export const loadAudit = cache(async (id: string): Promise<Audit | null> => {
  if (!/^[a-z0-9-]{3,64}$/.test(id)) return null;
  return SAMPLES[id] ?? (await getApp().engine.get(id));
});

/** True in the browser that started this check, or opened its unlock link. Samples keep decisions in the browser instead. */
export const mayEdit = async (id: string): Promise<boolean> => getApp().auditKeys.mayEdit(id, (await cookies()).toString());

/** Without the marks and outlines, an audit is small enough to hand to the browser. */
export const slim = (audit: Audit): Audit => ({
  ...audit,
  runs: audit.runs.map((r) =>
    r.state.status === "done" ? { ...r, state: { ...r.state, reading: { ...r.state.reading, marks: [], findings: r.state.reading.findings.map((f) => ({ ...f, marks: [], regions: [] })) } } } : r,
  ),
});
