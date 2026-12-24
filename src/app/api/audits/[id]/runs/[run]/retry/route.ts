import { getApp } from "@/server/app-instance";
import { retryRun } from "@/server/routes/audits";

export const runtime = "nodejs";
type Context = { params: Promise<{ id: string; run: string }> };
export const POST = (request: Request, { params }: Context) => retryRun(getApp())(request, params);
