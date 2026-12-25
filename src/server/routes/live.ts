/** One live try-on for a shopper. Every check that costs nothing comes before the paid call. */
import { PRODUCTS } from "@/catalog/products";
import type { App } from "@/server/app";
import {
  apiError, badRequest, bodyOf, clientKey, guarded, json, limit, noContent, notFound, readLimited, tooLarge, tooMany, wrongOrigin,
} from "@/server/http";
import { ImageProblem, MAX_UPLOAD_BYTES, prepareUpload, type PreparedUpload } from "@/server/images/prepare";
import { isTryId } from "@/server/live-tries";

/** Room for the form fields and multipart boundaries around the photo. */
const FORM_OVERHEAD = 64 * 1024;
const PHOTO_TOO_LARGE = "That photo is too big. Please use one under 12 MB.";

/** Seconds until the next UTC day, when the installation's daily cap starts again. */
const untilTomorrow = (now: Date): number =>
  Math.ceil((Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate() + 1) - now.getTime()) / 1000);

async function readForm(request: Request, bytes: Uint8Array): Promise<FormData | null> {
  const type = request.headers.get("content-type") ?? "";
  if (!type.toLowerCase().startsWith("multipart/form-data")) return null;
  try {
    return await new Response(bodyOf(bytes), { headers: { "content-type": type } }).formData();
  } catch {
    return null;
  }
}

export const getLiveStatus = (app: App) => (): Promise<Response> =>
  guarded("GET /api/live", async () => {
    await app.tries.sweep();
    return json(app.tries.status(app.tries.available ? await app.limits.liveDaily.left() : 0));
  });

export const postLive = (app: App) => (request: Request): Promise<Response> =>
  guarded("POST /api/live", async () => {
    await app.tries.sweep();
    const origin = wrongOrigin(request);
    if (origin) return origin;
    if (!app.tries.available) return apiError(503, "live-off", "Live try-ons are turned off here.");
    const limited = limit(app.limits.live, clientKey(request, app.trustProxy));
    if (limited) return limited;
    const take = await app.limits.liveDaily.take();
    if (!take.ok) return tooMany(untilTomorrow(app.now()));

    // The day's allowance is given back unless a try-on went out that may have cost a credit.
    let uncharged = true;
    try {
      const bytes = await readLimited(request, MAX_UPLOAD_BYTES + FORM_OVERHEAD);
      if (bytes === null) return tooLarge(PHOTO_TOO_LARGE);
      const form = await readForm(request, bytes);
      if (!form) return badRequest("Please send the form from the try-on page.");
      if (form.get("adult") !== "yes" || form.get("consent") !== "yes") {
        return apiError(400, "consent-needed", "Please confirm that you are an adult and that your photo may be used for this try-on.");
      }
      const productId = form.get("productId");
      if (typeof productId !== "string" || !PRODUCTS.some((p) => p.id === productId)) return badRequest("Please pick a product from this shop.");
      const file = form.get("photo");
      if (!(file instanceof Blob)) return badRequest("Please choose a photo.");
      if (file.size > MAX_UPLOAD_BYTES) return tooLarge(PHOTO_TOO_LARGE);

      let photo: PreparedUpload;
      try {
        photo = await prepareUpload(new Uint8Array(await file.arrayBuffer()));
      } catch (error) {
        if (!(error instanceof ImageProblem)) throw error;
        return error.code === "too-large" ? tooLarge(error.message) : apiError(400, "bad-image", error.message);
      }
      // An exception after submission can mean the paid reply could not be saved.
      uncharged = false;
      const tried = await app.tries.start(productId, photo);
      uncharged = tried.state.status === "failed" && !tried.state.failure.creditSpent;
      return json(tried, 201);
    } finally {
      if (uncharged) await app.limits.liveDaily.giveBack(take.day);
    }
  });

type IdParams = { id: string };
const badId = (): Response => badRequest("That try-on address is not valid.");
const gone = (): Response => notFound("This try-on is not here. It may have been deleted, or its 24 hours are up.");

export const getLiveTry = (app: App) => (_request: Request, params: Promise<IdParams>): Promise<Response> =>
  guarded("GET /api/live/[id]", async () => {
    await app.tries.sweep();
    const { id } = await params;
    if (!isTryId(id)) return badId();
    const tried = await app.tries.get(id);
    return tried ? json(tried) : gone();
  });

export const getLiveImage = (app: App) => (_request: Request, params: Promise<IdParams>): Promise<Response> =>
  guarded("GET /api/live/[id]/image", async () => {
    await app.tries.sweep();
    const { id } = await params;
    if (!isTryId(id)) return badId();
    const image = await app.tries.image(id);
    if (!image) return gone();
    return new Response(bodyOf(image.bytes), {
      status: 200,
      headers: { "content-type": image.mime, "cache-control": "private, no-store", "x-content-type-options": "nosniff" },
    });
  });

export const deleteLiveTry = (app: App) => (request: Request, params: Promise<IdParams>): Promise<Response> =>
  guarded("DELETE /api/live/[id]", async () => {
    await app.tries.sweep();
    const origin = wrongOrigin(request);
    if (origin) return origin;
    const { id } = await params;
    if (!isTryId(id)) return badId();
    await app.tries.remove(id);
    return noContent();
  });
