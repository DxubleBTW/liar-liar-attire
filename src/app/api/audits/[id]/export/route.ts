import { getApp } from "@/server/app-instance";
import { exportAudit } from "@/server/routes/audits";

export const runtime = "nodejs";
type Context = { params: Promise<{ id: string }> };
export const GET = (request: Request, { params }: Context) => exportAudit(getApp())(request, params);
