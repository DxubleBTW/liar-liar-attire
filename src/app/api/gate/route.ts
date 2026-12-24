import { getApp } from "@/server/app-instance";
import { getGate } from "@/server/routes/gate";

export const runtime = "nodejs";
export const GET = (request: Request) => getGate(getApp())(request);
