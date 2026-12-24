import { getApp } from "@/server/app-instance";
import { createAudit } from "@/server/routes/audits";

export const runtime = "nodejs";
export const POST = (request: Request) => createAudit(getApp())(request);
