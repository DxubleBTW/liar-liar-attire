import { getApp } from "@/server/app-instance";
import { unlockAudit } from "@/server/routes/audits";

export const runtime = "nodejs";
export const GET = (request: Request, context: { params: Promise<{ id: string }> }) => unlockAudit(getApp())(request, context.params);
