/** Only what worker.ts uses of the Workers runtime. */
declare module "cloudflare:workers" {
  export class DurableObject<E> {
    protected readonly ctx: DurableObjectState;
    protected readonly env: E;
    constructor(ctx: DurableObjectState, env: E);
    fetch?(request: Request): Promise<Response>;
    alarm?(): Promise<void>;
  }
}

interface DurableObjectState {
  readonly storage: import("./finish-later").FinisherStorage & { readonly sql: import("../src/server/store/sql-store").SqlDatabase };
  waitUntil(work: Promise<unknown>): void;
}

interface Env {
  readonly ASSETS: { fetch(url: URL): Promise<Response> };
  readonly SITE: { idFromName(name: string): unknown; get(id: unknown): { fetch(request: Request): Promise<Response> } };
}

declare module "*.wasm" {
  const compiled: WebAssembly.Module;
  export default compiled;
}

/** Made by the OpenNext build. */
declare module "*/.open-next/worker.js" {
  const worker: { fetch(request: Request, env: Env, ctx: DurableObjectState): Promise<Response> };
  export default worker;
}
