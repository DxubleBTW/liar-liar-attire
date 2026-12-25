/**
 * The public site with a pretend Clothsy in front of fetch, to try a judge check in Cloudflare's own runtime.
 * It answers for Clothsy's address itself and never passes such a request on, so it cannot spend a credit.
 * Local only: npm run preview:judge. Nothing deploys this file.
 */
import { DEFAULT_BASE_URL } from "clothsy-ai";
import halfmoon from "../../assets/replay/6b5752cc12af45cc9fef3b3fc0e42ef43057929b3cf7d8092ec998951f91a4bc.jpg";
import harbor from "../../assets/replay/992ee2f0cbecb46e82ee034996816ab0fcc22281e568543c768d8025a3ff91e8.jpg";
import shirt from "../fixtures/clothsy-shirt-2-p1.jpg";
import { getProduct } from "@/catalog/products";
import worker, { Site } from "../../cloudflare/worker";

/** Wrangler bundles these files as bytes (see rules in wrangler.jsonc). Next's types describe every .jpg as a picture for a page. */
const bytes = (file: unknown): ArrayBuffer => file as ArrayBuffer;
/** Real pictures of Person A, bought before. */
const PICTURES = new Map<string, ArrayBuffer>([
  [getProduct("halfmoon-logo-tee").tryOnTitle, bytes(halfmoon)],
  [getProduct("harbor-stripe-tee").tryOnTitle, bytes(harbor)],
]);
const POLLS_UNTIL_DONE = 2;

const base = new URL(DEFAULT_BASE_URL);
const tries = new Map<string, { picture: ArrayBuffer; polls: number }>();
const byKey = new Map<string, string>();
let next = 1;

async function answer(request: Request): Promise<Response> {
  const { pathname } = new URL(request.url);
  const picture = /^\/results\/(.+)\.jpg$/.exec(pathname)?.[1];
  if (picture) {
    const found = tries.get(picture);
    return found ? new Response(found.picture, { headers: { "content-type": "image/jpeg" } }) : new Response("gone", { status: 404 });
  }
  const route = pathname.replace(base.pathname, "");
  if (request.method === "POST" && route === "/images") {
    await request.arrayBuffer();
    return Response.json({ id: `img_fake_${next++}`, expiresAt: new Date(Date.now() + 86_400_000).toISOString() }, { status: 201 });
  }
  if (request.method === "POST" && route === "/tryons") {
    const key = request.headers.get("idempotency-key") ?? "";
    const { title } = await request.json() as { title?: string };
    const id = byKey.get(key) ?? `tryon_fake_${next++}`;
    byKey.set(key, id);
    if (!tries.has(id)) tries.set(id, { picture: PICTURES.get(title ?? "") ?? bytes(shirt), polls: 0 });
    console.log(`pretend Clothsy: ${byKey.size} try-ons started`);
    return Response.json({ id, status: "pending", pollUrl: `${base.pathname}/tryons/${id}` }, { status: 202 });
  }
  const id = /^\/tryons\/([^/]+)$/.exec(route)?.[1] ?? "";
  const found = tries.get(id);
  if (request.method !== "GET" || !found) return Response.json({ error: "not found", code: "NOT_FOUND" }, { status: 404 });
  const done = ++found.polls >= POLLS_UNTIL_DONE;
  return Response.json({ id, status: done ? "success" : "pending", resultUrl: done ? `${base.origin}/results/${id}.jpg` : null });
}

const real = globalThis.fetch;
globalThis.fetch = (input, init) => {
  const request = new Request(input, init);
  return new URL(request.url).hostname === base.hostname ? answer(request) : real(input, init);
};

export { Site };
export default worker;
