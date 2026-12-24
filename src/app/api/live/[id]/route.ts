import { getApp } from "@/server/app-instance";
import { deleteLiveTry, getLiveTry } from "@/server/routes/live";

export const runtime = "nodejs";
type Context = { params: Promise<{ id: string }> };
export const GET = (request: Request, { params }: Context) => getLiveTry(getApp())(request, params);
export const DELETE = (request: Request, { params }: Context) => deleteLiveTry(getApp())(request, params);
