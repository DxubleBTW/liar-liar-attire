import { getApp } from "@/server/app-instance";
import { getImage } from "@/server/routes/pictures";

export const runtime = "nodejs";
type Context = { params: Promise<{ hash: string }> };
export const GET = (request: Request, { params }: Context) => getImage(getApp())(request, params);
