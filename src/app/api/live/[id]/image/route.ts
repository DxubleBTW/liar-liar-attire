import { getApp } from "@/server/app-instance";
import { getLiveImage } from "@/server/routes/live";

export const runtime = "nodejs";
type Context = { params: Promise<{ id: string }> };
export const GET = (request: Request, { params }: Context) => getLiveImage(getApp())(request, params);
