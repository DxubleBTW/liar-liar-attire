import { getShirt } from "@/server/routes/pictures";

export const runtime = "nodejs";
export const GET = (request: Request) => getShirt()(request);
