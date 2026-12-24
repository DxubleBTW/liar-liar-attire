"use client";
/** Human decisions. On your own audits they live on the server. On the sample they stay in this browser. */
import { useCallback, useSyncExternalStore } from "react";
import { z } from "zod";
import { OverrideSchema, type Override } from "@/core/domain";

const StoredSchema = z.record(z.string(), OverrideSchema);
type Stored = Record<string, Override>;
const NONE: Stored = {};
const nameOf = (auditId: string): string => `lla-decisions-${auditId}`;
const parsed = new Map<string, { text: string | null; value: Stored }>();

function read(auditId: string): Stored {
  const text = window.localStorage.getItem(nameOf(auditId));
  const known = parsed.get(auditId);
  if (known && known.text === text) return known.value;
  let value = NONE;
  try {
    const result = StoredSchema.safeParse(JSON.parse(text ?? "{}"));
    if (result.success) value = result.data;
  } catch {
    // Someone else wrote to this key. Decisions on a sample are not worth an error page.
  }
  parsed.set(auditId, { text, value });
  return value;
}

const listeners = new Set<() => void>();
function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  window.addEventListener("storage", listener);
  return () => {
    listeners.delete(listener);
    window.removeEventListener("storage", listener);
  };
}

export function useSampleOverrides(auditId: string, enabled: boolean): { overrides: Stored; set: (key: string, choice: Override | null) => void } {
  const overrides = useSyncExternalStore(subscribe, () => (enabled ? read(auditId) : NONE), () => NONE);
  const set = useCallback((key: string, choice: Override | null) => {
    const { [key]: _gone, ...others } = read(auditId);
    window.localStorage.setItem(nameOf(auditId), JSON.stringify(choice ? { ...others, [key]: choice } : others));
    listeners.forEach((l) => l());
  }, [auditId]);
  return { overrides, set };
}
