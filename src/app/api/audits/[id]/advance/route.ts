import { getApp } from "@/server/app-instance";
import { advanceAudit } from "@/server/routes/audits";

export const runtime = "nodejs";
type Context = { params: Promise<{ id: string }> };
export const POST = (request: Request, { params }: Context) => advanceAudit(getApp())(request, params);
