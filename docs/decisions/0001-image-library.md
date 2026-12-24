# 0001: Image library

## Context

The server decodes untrusted shopper uploads, re-encodes them, checks try-on results that must be stored unchanged, and turns pictures into pixels for measuring. The simulator and the garment pictures also need JPEG and PNG encoding.

## Choice

`sharp` (`^0.35.6` in `package.json`) is the only image library. It is used only in server and tool code:

- `src/server/images/prepare.ts`, the only way outside image bytes get in: `prepareUpload`, `inspectResult`, `decodeRaster`.
- `src/server/measure.ts`, `src/server/garments.ts`, `src/server/photos.ts`, `src/server/providers/simulated.ts`.

`next.config.ts` lists it in `serverExternalPackages`, so Next.js does not bundle it.

`src/core` uses no image library. It works on plain RGBA pixels (`core/image/raster.ts`) "so the same code runs on the server and in a browser."

Reasons visible in the code:

- Uploads are decoded and re-encoded from bare pixels "so nothing but pixels survives (no EXIF, GPS, XMP or ICC)."
- Decoding untrusted files uses a pixel cap (`limitInputPixels`, 40,000,000), stops on any decode error (`failOn: "error"`) and applies EXIF rotation (`autoOrient`).
- `inspectResult` calls `stats()`, which "reads every pixel, so a truncated or damaged file fails here."
- The type is decided from the first bytes of the file, never from a name or a header. This check is our own code, not sharp's.

Why sharp and not another library: Reason not recorded.

## What we gave up

- A native dependency that must be kept out of the bundle and installed for the platform it runs on.
- All routes that touch images need the Node runtime. Every route file sets `runtime = "nodejs"`.
- The detector cannot call library functions for its pixel work. It has its own pixel and color code in `src/core/image`.

## When to change it

- If a route must run on a runtime that cannot load native modules.
- If the decoder settings above can no longer be expressed with sharp.
