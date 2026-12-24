# Running on Vercel: what must change first

This page lists what has to change before the app can run on Vercel. It does not deploy anything. Nothing below has been tried on Vercel.

## 1. Storage: a new Store is needed

The file store (`createFileStore()` in `src/server/store/file-store.ts`) writes to `DATA_DIR` on local disk, or `./.data` when it is unset. Local disk on Vercel does not persist, and it is not shared between instances. Audits, pictures, the credit ledger, shopper try-ons and the daily live cap would be lost or split between instances.

A Blob or database version of the `Store` interface (`src/server/store/memory-store.ts`, with `BlobStore` and `RecordStore` in `src/server/contracts.ts`) is needed for anything but the sample pages. It must keep what the code relies on:

- `blobs.put()` names bytes by their SHA-256 and stores them unchanged. `blobs.get()` returns bytes only when they still match the hash.
- `records.update()` must be atomic across every instance. The credit ledger, the daily cap, the private-picture markers and the engine's run claims all depend on it. Without it, two instances could pay twice for one try-on.
- Collection and id names follow the rule in `assertName()`.

Where the store is chosen:
- The web app: `getStore()` in `src/server/store/index.ts`.
- The tools call `createFileStore()` directly: `src/cli/live-session.ts`, `src/cli/save-replay.ts` and `src/cli/check.ts`. They must use the same new store, or live audits made by `live-check` will not reach the web app and the tools will keep a separate ledger.

The sample pages read only shipped files: the shipped audits in `src/sample/data`, their pictures in `public/sample`, the test photos in `assets/people`, and the mannequins drawn in code. `next.config.ts` adds `assets/people/*.jpg` and the garment pictures in `assets/garments` to the server bundle through `outputFileTracingIncludes`.

The replay pack in `assets/replay` is read at run time too, when someone plays back saved results from the new-check page. `outputFileTracingIncludes` covers it. The shipped audit `clothsy-real` does not need it: its pictures are in `public/sample`.

## 2. Environment variables

Set these in the project's environment settings. Never give the key a `NEXT_PUBLIC_` prefix.

| Variable | What it does | Notes |
|---|---|---|
| `CLOTHSY_API_KEY` | The Clothsy key. Server only. | Without it, live try-ons stay off. |
| `LIVE_TRYON_ENABLED` | Live try-ons for shoppers are on only when this is exactly `yes`. | Also needs a key and a budget. |
| `LIVE_CREDIT_BUDGET` | Most credits this ledger may ever count. `.env.example` sets 100. | Must be a whole number, or live stays off. |
| `CLOTHSY_RESULT_HOSTS` | Optional. Extra host names that result pictures may be downloaded from, comma-separated. | Entries that are not plain host names are ignored with one warning. |
| `TRUST_PROXY` | Must be `yes` on Vercel. See section 5. | `.env.example` leaves it empty. |
| `DATA_DIR` | Folder for the file store. | Has no lasting effect on Vercel. A new store needs its own settings, also in environment variables. |

## 3. Request body size against our upload limit

`POST /api/live` accepts up to 12 MB for the photo (`MAX_UPLOAD_BYTES` in `src/server/images/prepare.ts`), plus 64 KB for the form (`FORM_OVERHEAD` in `src/server/routes/live.ts`). JSON routes accept up to 64 KB (`MAX_JSON_BYTES`).

Vercel's documentation gives a request body limit for functions of 4.5 MB. We have not checked this against the current docs, so confirm it first. If it holds, a photo larger than that never reaches our code, and the shopper does not see our "under 12 MB" message.

Ways to close the gap, none of them built yet:
- Lower `MAX_UPLOAD_BYTES` below the host limit. The text "under 12 MB" is written out in two places: `MESSAGES["too-large"]` in `prepare.ts` and `PHOTO_TOO_LARGE` in `routes/live.ts`.
- Shrink the photo in the browser before it is sent. The server already shrinks it to 1600 px and at most 4 MB.
- Upload the photo straight to the new blob store, and send only a reference.

## 4. Function duration against our longest routes

No route sets `maxDuration`, so each runs under Vercel's default for the plan. We have not looked up the current defaults or measured our routes.

- `POST /api/audits/[id]/advance` starts no new work after 4 seconds (`ADVANCE_MS`). A run that has already started is not cut off, so a call can last longer.
- `POST /api/live` sweeps expired tries, decodes and re-encodes the photo, then uploads two images and creates a try-on through the SDK. Our code puts no upper bound on this. `engine.ts` assumes a start can take up to 10 minutes (`STARTING_STALE_MS`, "two uploads and a create, each with SDK retries").
- `GET /api/live/[id]` polls once. When the try-on is done, it downloads the picture (15 s timeout in `safe-fetch.ts`), checks it, and measures it.

Measure these routes, then set `maxDuration` on them in their route files. If a route runs out of time after a create went out, the ledger keeps the reservation. The next start sends the same Idempotency-Key, so nothing is paid twice. The shopper's try record may be left behind, though: the clean-up in `start()` runs only when the call itself gets to finish.

## 5. TRUST_PROXY must be set

`clientKey()` in `src/server/http.ts` uses the first `x-forwarded-for` entry only when `TRUST_PROXY` is `yes`. Without it, every visitor shares one key. Then all visitors together get 10 new audits per hour, 120 advance calls per minute and 3 shopper try-ons per 24 hours.

Set `TRUST_PROXY=yes`. Before relying on it, check how Vercel sets `x-forwarded-for`. The code trusts the first entry, so that entry must come from Vercel and not from the visitor.

## 6. Other things that behave differently

- The per-client rate limits are kept in each process's memory (`createRateLimiter`). On several instances, each one counts on its own, so a visitor can get more than the limit. The installation-wide daily cap is in the store and is shared once the store is.
- `getApp()` keeps one app per process on `globalThis`. Each instance builds its own.
- `sharp` is a native module, listed in `serverExternalPackages`. It must be installed for the platform the functions run on.
- `npm run live-check` and `npm run first-live-test` need a person at a terminal to type "yes". They do not run on Vercel. Run them from a machine that uses the same store.
