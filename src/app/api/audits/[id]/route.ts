import { getApp } from "@/server/app-instance";
import { deleteAudit, getAudit } from "@/server/routes/audits";

export const runtime = "nodejs";
type Context = { params: Promise<{ id: string }> };
export const GET = (request: Request, { params }: Context) => getAudit(getApp())(request, params);
export const DELETE = (request: Request, { params }: Context) => deleteAudit(getApp())(request, params);
