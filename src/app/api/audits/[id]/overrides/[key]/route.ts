import { getApp } from "@/server/app-instance";
import { deleteOverride, putOverride } from "@/server/routes/audits";

export const runtime = "nodejs";
type Context = { params: Promise<{ id: string; key: string }> };
export const PUT = (request: Request, { params }: Context) => putOverride(getApp())(request, params);
export const DELETE = (request: Request, { params }: Context) => deleteOverride(getApp())(request, params);
