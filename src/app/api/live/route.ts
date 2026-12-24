import { getApp } from "@/server/app-instance";
import { getLiveStatus, postLive } from "@/server/routes/live";

export const runtime = "nodejs";
export const GET = () => getLiveStatus(getApp())();
export const POST = (request: Request) => postLive(getApp())(request);
