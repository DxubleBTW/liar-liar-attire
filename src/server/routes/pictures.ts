/** Public pictures: audit results by hash, the photo set, and the test shirt. Shopper uploads are never served here. */
import { ContentHashSchema } from "@/core/domain";
import { DRAWN_PEOPLE, FICTIONAL_PEOPLE, OWN_PHOTO } from "@/core/people";
import { createDesign, SHIRT_VERSION, type DesignId } from "@/core/shirt/design";
import { shapesToSvg, shirtShapes } from "@/core/shirt/shapes";
import type { App } from "@/server/app";
import { badRequest, bodyOf, guarded, json, notFound } from "@/server/http";

const IMMUTABLE = "public, max-age=31536000, immutable";

export const getImage = (app: App) => (_request: Request, params: Promise<{ hash: string }>): Promise<Response> =>
  guarded("GET /api/images/[hash]", async () => {
    const parsed = ContentHashSchema.safeParse((await params).hash);
    if (!parsed.success) return badRequest("That picture address is not valid.");
    // A shopper's photo or result looks the same as an unknown picture from outside. The private mark is written before
    // the picture, so asking for the picture first and the mark second leaves no moment in which one slips through.
    const blob = await app.store.blobs.get(parsed.data);
    if (!blob || (await app.tries.isPrivate(parsed.data))) return notFound("We could not find that picture.");
    return new Response(bodyOf(blob.bytes), {
      status: 200,
      headers: { "content-type": blob.mime, "cache-control": IMMUTABLE, "x-content-type-options": "nosniff" },
    });
  });

const PHOTO_SET = new Set([...DRAWN_PEOPLE, ...FICTIONAL_PEOPLE].map((p) => p.id));

export const getPersonPhoto = (app: App) => (_request: Request, params: Promise<{ id: string }>): Promise<Response> =>
  guarded("GET /api/people/[id]/photo", async () => {
    const { id } = await params;
    const own = OWN_PHOTO.test(id);
    if (!own && !PHOTO_SET.has(id)) return notFound("There is no such person in the photo set.");
    const found = await app.photos.photo(id);
    if (!found) return notFound("There is no such person in the photo set.");
    return new Response(bodyOf(found.bytes), {
      status: 200,
      headers: { "content-type": found.mime, "cache-control": own ? "private, no-store" : "public, max-age=86400", "x-content-type-options": "nosniff" },
    });
  });

const DESIGNS: readonly DesignId[] = ["blocks", "grid", "stripes", "plain"];
const isDesign = (value: string): value is DesignId => DESIGNS.some((d) => d === value);

/** The test shirt as a drawing to print, or as the exact design it was drawn from. */
export const getShirt = () => (request: Request): Promise<Response> =>
  guarded("GET /api/shirt", async () => {
    const query = new URL(request.url).searchParams;
    const designId = query.get("design") ?? "blocks";
    const format = query.get("format") ?? "svg";
    if (!isDesign(designId) || (format !== "svg" && format !== "json")) return badRequest("Choose a shirt design and svg or json.");
    const design = createDesign(designId);
    const download = query.get("download") === "1" ? { "content-disposition": `attachment; filename="test-shirt-${design.id}-v${SHIRT_VERSION}.${format}"` } : {};
    if (format === "json") return json({ shirtVersion: SHIRT_VERSION, design }, 200, { "cache-control": "public, max-age=3600", ...download });
    return new Response(shapesToSvg(shirtShapes(design), { title: `Test shirt: ${design.name}` }), {
      status: 200,
      headers: { "content-type": "image/svg+xml; charset=utf-8", "cache-control": "public, max-age=3600", "x-content-type-options": "nosniff", ...download },
    });
  });
