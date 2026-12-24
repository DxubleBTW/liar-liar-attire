/**
 * What a shop page asks before it shows a try-on. It fails closed: anything it cannot vouch for, including its
 * own errors, comes back as "photo" with HTTP 200, so the page shows the normal product photo.
 */
import { cell, leadRun } from "@/core/audit";
import type { Audit } from "@/core/domain";
import type { GateReply } from "@/shared/api";
import type { App } from "@/server/app";
import { json, logError } from "@/server/http";
import { findAudit, isAuditId } from "./audits";

export const DEFAULT_CAPTION = "AI preview. Details may differ from the real garment.";

const labelOf = (audit: Audit | null): string => (audit?.mode === "simulated" ? "Simulated try-on" : "AI-generated try-on");

const photo = (audit: Audit | null, reason: string, decidedBy: GateReply["decidedBy"] = "nobody"): GateReply => ({
  show: "photo", image: null, caption: null, label: labelOf(audit), mode: audit?.mode ?? null, reason, decidedBy,
});

async function answer(app: App, query: URLSearchParams): Promise<GateReply> {
  const auditId = query.get("audit") ?? "";
  const productId = query.get("product") ?? "";
  const personId = query.get("person") ?? "";
  if (!isAuditId(auditId) || productId === "" || personId === "") return photo(null, "The audit, product or person is missing or not valid.");
  const audit = await findAudit(app, auditId);
  if (!audit) return photo(null, "There is no such audit.");
  if (!audit.productIds.includes(productId) || !audit.personIds.includes(personId)) return photo(audit, "This product and person are not in the audit.");

  const c = cell(audit, productId, personId);
  if (c.override?.verdict === "check") return photo(audit, `Held back by hand: ${c.override.note}`, "person");
  // The same try the evidence page leads with, so shoppers see the picture that was judged.
  const shown = leadRun(audit, c);
  if (!shown) return photo(audit, "There is no finished try-on for this pair yet, or it failed.");
  const image = app.sampleAudit(audit.id) ? `/sample/${shown.state.image}.jpg` : `/api/images/${shown.state.image}`;
  const show = (verdict: "safe" | "warn", reason: string, decidedBy: GateReply["decidedBy"]): GateReply => ({
    show: verdict === "safe" ? "preview" : "caption",
    image,
    caption: verdict === "safe" ? null : (c.decision?.shopperCaption ?? DEFAULT_CAPTION),
    label: labelOf(audit),
    mode: audit.mode,
    reason,
    decidedBy,
  });

  if (c.override) return show(c.override.verdict === "safe" ? "safe" : "warn", `Decided by hand: ${c.override.note}`, "person");
  if (!c.decision) return photo(audit, "Some tries of this pair are still running.");
  if (c.decision.verdict === "check") return photo(audit, c.decision.reason, "checker");
  return show(c.decision.verdict, c.decision.reason, "checker");
}

export const getGate = (app: App) => async (request: Request): Promise<Response> => {
  let reply: GateReply;
  try {
    reply = await answer(app, new URL(request.url).searchParams);
  } catch (error) {
    logError("GET /api/gate", error);
    reply = photo(null, "Something went wrong while checking, so the product photo is shown.");
  }
  return json(reply);
};
