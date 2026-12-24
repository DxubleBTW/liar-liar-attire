import { getApp } from "@/server/app-instance";
import { getPersonPhoto } from "@/server/routes/pictures";

export const runtime = "nodejs";
type Context = { params: Promise<{ id: string }> };
export const GET = (request: Request, { params }: Context) => getPersonPhoto(getApp())(request, params);
