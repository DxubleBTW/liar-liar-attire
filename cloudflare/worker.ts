/**
 * The public site on Cloudflare. Pictures and scripts are served as files. Everything else goes to one Durable Object:
 * the free plan gives a plain Worker too little computing time to measure a picture, and one object with its own
 * database means every visitor sees the same checks. Paid try-ons are always off here.
 */
import { DurableObject } from "cloudflare:workers";
import DECODER from "@jsquash/jpeg/codec/dec/mozjpeg_dec.wasm";
import ENCODER from "@jsquash/jpeg/codec/enc/mozjpeg_enc.wasm";
import { createWasmJpeg } from "@/server/images/jpeg-wasm";
import { createSqlStore } from "@/server/store/sql-store";
import next from "../.open-next/worker.js";
import { APP_FILES } from "./app-files";

export class Site extends DurableObject<Env> {
  constructor(ctx: DurableObjectState, env: Env) {
    super(ctx, env);
    // An object can start again inside a process that already ran one. The old app would hold on to the old database.
    globalThis.liarLiarApp = undefined;
    globalThis.liarLiarPlatform = {
      store: createSqlStore(ctx.storage.sql),
      jpeg: createWasmJpeg({ decoder: DECODER, encoder: ENCODER }),
      async asset(name) {
        const file = await env.ASSETS.fetch(new URL(`${APP_FILES}/${name}`, "https://files.invalid"));
        return file.ok ? new Uint8Array(await file.arrayBuffer()) : null;
      },
    };
  }

  override fetch(request: Request): Promise<Response> {
    return next.fetch(request, this.env, this.ctx);
  }
}

const worker = {
  async fetch(request: Request, env: Env): Promise<Response> {
    // The app reads these files itself. Visitors get its pictures through the app's own addresses.
    if (new URL(request.url).pathname.startsWith(`${APP_FILES}/`)) return new Response("Not found", { status: 404 });
    const headers = new Headers(request.headers);
    // Visitors can send any x-forwarded-for. This one is filled in by Cloudflare, and the limits per visitor rely on it.
    headers.set("x-forwarded-for", request.headers.get("cf-connecting-ip") ?? "");
    return env.SITE.get(env.SITE.idFromName("site")).fetch(new Request(request, { headers }));
  },
};
export default worker;
