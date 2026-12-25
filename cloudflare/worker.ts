/**
 * The public site on Cloudflare. Pictures and scripts are served as files. Everything else goes to one Durable Object:
 * the free plan gives a plain Worker too little computing time to measure a picture, and one object with its own
 * database means every visitor sees the same checks and one credit ledger counts every paid try-on.
 */
import { DurableObject } from "cloudflare:workers";
import DECODER from "@jsquash/jpeg/codec/dec/mozjpeg_dec.wasm";
import ENCODER from "@jsquash/jpeg/codec/enc/mozjpeg_enc.wasm";
import { progress } from "@/core/audit";
import { createWasmJpeg } from "@/server/images/jpeg-wasm";
import { createSqlStore } from "@/server/store/sql-store";
import { AuditReplySchema } from "@/shared/api";
import next from "../.open-next/worker.js";
import { APP_FILES } from "./app-files";
import { createFinisher } from "./finish-later";
import { ADDRESS } from "./site-address";

export class Site extends DurableObject<Env> {
  private readonly finisher = createFinisher({ storage: this.ctx.storage, step: (id) => this.moveForward(id) });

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
      finishLater: (id) => this.finisher.add(id),
    };
  }

  override fetch(request: Request): Promise<Response> {
    return next.fetch(request, this.env, this.ctx);
  }

  /** Cloudflare calls this at the time set in finish-later.ts. */
  override alarm(): Promise<void> {
    return this.finisher.ring();
  }

  /** The same request an open page sends, with its own share of the limits per visitor. */
  private async moveForward(id: string): Promise<boolean> {
    const reply = await this.fetch(new Request(`${ADDRESS}/api/audits/${id}/advance`, { method: "POST", headers: { "x-forwarded-for": "the site itself" } }));
    // Deleted before it started.
    if (reply.status === 404) return true;
    if (!reply.ok) throw new Error(`The app answered ${reply.status}.`);
    return progress(AuditReplySchema.parse(await reply.json()).audit).waiting === 0;
  }
}

const worker = {
  async fetch(request: Request, env: Env): Promise<Response> {
    const { hostname, pathname, search } = new URL(request.url);
    // The app reads these files itself. Visitors get its pictures through the app's own addresses.
    if (pathname.startsWith(`${APP_FILES}/`)) return new Response("Not found", { status: 404 });
    if (hostname.endsWith(".workers.dev")) return new Response(null, { status: 308, headers: { location: `${ADDRESS}${pathname}${search}` } });
    const headers = new Headers(request.headers);
    // Visitors can send any x-forwarded-for. This one is filled in by Cloudflare, and the limits per visitor rely on it.
    headers.set("x-forwarded-for", request.headers.get("cf-connecting-ip") ?? "");
    return env.SITE.get(env.SITE.idFromName("site")).fetch(new Request(request, { headers }));
  },
};
export default worker;
