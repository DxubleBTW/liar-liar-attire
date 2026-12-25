# HTTP API

Every route lives under `src/app/api` and calls a handler in `src/server/routes`. Schemas are in `src/shared/api.ts` and `src/core/domain.ts`.

## Rules for every route

- All routes run on the Node runtime.
- An error reply has this body, with `cache-control: no-store`:

  ```json
  { "error": { "code": "bad-request", "message": "Text that is safe to show.", "retryAfter": 30 } }
  ```

  `retryAfter` is only on `too-many-requests`, and the same number is sent in a `retry-after` header. The codes are `bad-request`, `not-found`, `too-many-requests`, `too-large`, `bad-image`, `consent-needed`, `live-off`, `wrong-code`, `conflict`, `read-only` and `server`.
- Any unexpected error becomes 500 `server`: "Something went wrong on our side." Only the error's name is logged.
- Routes that change something check the `Origin` header. If it is present and its host is not the `Host` header, the reply is **403** with code `bad-request`. A request with no `Origin` header passes.
- JSON bodies are capped at 64 KB (`MAX_JSON_BYTES` in `server/http.ts`), counted as the bytes arrive. Over the cap: 413 `too-large`. Text that is not JSON, or that does not match the schema: 400 `bad-request`. JSON bodies are strict, so unknown fields are refused.
- Per-client limits tell clients apart by a hash of the first `x-forwarded-for` entry, but only when `TRUST_PROXY` is `yes`. Otherwise every client shares one key and so shares every per-client limit. These limits are kept in memory in each process.
- An audit id is 3 to 64 characters of `a-z`, `0-9` and `-`, and must start with a letter or digit.
- Anyone with an audit's address can read it. Changing it needs the key in the `lla_edit_<id>` cookie. The browser that created the audit gets the cookie, and so does one that opens the unlock link. Without it, retry, delete and override reply **403** `read-only`. The store keeps only the SHA-256 of a key (`server/audit-keys.ts`).
- Three audits ship with the app: `sample-first` and `sample-update` are simulated, `clothsy-real` holds real Clothsy results. They can be read and exported. Anything that would change them gets 409 `conflict`: "This check ships with the app, so it cannot be changed here. Start your own check to keep decisions."

## Audits

### `POST /api/audits`

Starts a simulated audit, or a replay audit that plays back saved Clothsy results for free. With the judge code it starts a small live audit. Larger live audits start with `npm run live-check`.

Body (JSON, `NewAuditSchema`):

| Field | Rule |
|---|---|
| `name` | 1 to 120 characters after trimming |
| `mode` | `"simulated"` or `"replay"` |
| `scenario` | `"first"` or `"update"`. Required for simulated. Not allowed for replay |
| `productIds` | 1 to 6 ids from the catalog, each once. For replay, only products the replay pack holds |
| `personIds` | Simulated: 1 to 5 sample people (`m1` to `m5`), each once. Replay: 1 to 5 people the replay pack holds, which may include the test photos `p1` to `p5` |
| `repeats` | whole number 1 to 3, default 1. For replay, at most the largest saved repeat |
| `control` | boolean. Default `true` for simulated. For replay the default is `false` and `true` is refused, because the pack has no plain shirt |
| `baselineId` | an existing audit id (sample or stored) with the same `mode`, or `null` (default) |

A live audit has its own strict body: `mode: "live"`, `code` (the judge code; spaces, dashes and capitals do not matter), `name`, `productIds` (1 or 2) and `personIds` (exactly one of the test photos `p1` to `p5`). Its id starts with `judge-`.

Success: **201** `{ "audit": Audit }`, with a `set-cookie` header that lets this browser change the audit. The cookie is `HttpOnly` and `SameSite=Lax`, and `Secure` on https. Every run is queued.

Errors:
- 403 `bad-request`: wrong origin.
- 429 `too-many-requests`: more than 10 new audits per client per hour.
- 413 `too-large`: body over 64 KB.
- 400 `bad-request`: not JSON, wrong shape, an extra field, or an unknown `mode`. Also "Please pick products from this shop's catalog, each one once.", "Audits started here can use the drawn mannequins only, each one once." "We could not find the earlier audit to compare with." and "Only checks of the same kind can be compared. A simulated check says nothing about real results." For replay: "Those saved results are not in this installation." when a product or person is not in the pack or there is no pack, "Please pick each person once.", "The saved results hold at most N tries per product and person." and "The saved results have no plain white shirt. Leave it out of this check."
- For live: 503 `live-off` when judge checks are not switched on, 403 `wrong-code`, and 409 `live-off` when the day's share or the budget has too few credits left. Nothing is sent to Clothsy in any of these cases.
- 500 `server`.

### `GET /api/audits/[id]`

Success: **200** `{ "audit": Audit }`. Works for the sample ids.

Errors: 400 "That audit address is not valid.", 404 "We could not find that audit. It may have been deleted.", 500.

### `GET /api/audits/[id]/unlock?key=`

Gives one browser the right to change an audit. `live-check` prints this link, because a paid audit does not start in a browser. The link works once: opening it swaps its key for a new one that only that browser has.

Success: **303** to `/audits/[id]`, with the cookie.

Errors: 400 bad id, 403 `read-only` "This unlock link was used already or does not fit this check. Run the same live-check command again for a new one.", 500.

Only the five newest links of an audit work, so an old one left in a log does not.

### `DELETE /api/audits/[id]`

Deletes the audit record. It also deletes the audit's pictures, except those that another audit or the credit ledger still points to. If another audit cannot be read, no picture is deleted.

Success: **204**, also when the audit did not exist.

Errors: 403 wrong origin, 403 `read-only` without the key, 400 bad id, 409 for a sample, 409 `conflict` for a judge check while Clothsy is making one of its pictures, 500.

### `POST /api/audits/[id]/advance`

No body is read. Runs the engine for up to 4 seconds (`ADVANCE_MS`), with at most 4 runs in flight. A live audit from the command line comes back unchanged, because only `live-check` advances it. A judge check moves forward at most once every 2.5 seconds, and comes back unchanged in between.

Success: **200** `{ "audit": Audit }`.

Errors: 403 wrong origin, 429 over 120 calls per client per minute (shared with retry), 400 bad id, 409 for a sample, 404 no such audit, 500.

### `POST /api/audits/[id]/runs/[run]/retry`

Puts one failed run back in the queue when its failure is retryable. A queued or running run is left as it is. Runs of a live audit from the command line are refused, because another try can cost a credit and only `live-check` shows the price first. A judge check may be tried again by the browser that started it, within the credits that are left.

Success: **200** `{ "audit": Audit }`.

Errors: 403 wrong origin, 403 `read-only` without the key, 429 (the same 120 per minute limiter as advance), 400 bad id, 409 for a sample, 404 for an unknown audit or "That try-on is not part of this audit.", 409 `conflict` "Paid try-ons are tried again from the command line, where the price is shown first." for a live audit from the command line, 409 `live-off` for a judge check when too few credits are left, 409 `conflict` "This try-on cannot be tried again. Only a failed try-on that can be retried goes back in the queue.", 500.

### `PUT /api/audits/[id]/overrides/[key]`

Saves a human decision for one cell. `key` is `<productId>~<personId>`, URL-encoded.

Body (JSON, `OverrideInputSchema`): `{ "verdict": "safe" | "warn" | "check", "note": string }`. The note is 3 to 500 characters after trimming. The server adds the time.

Success: **200** `{ "audit": Audit }`.

Errors: 403 wrong origin, 403 `read-only` without the key, 400 bad id, 409 for a sample, 409 "This preview has not finished or never arrived, so it cannot be approved." for a verdict other than `check`, 404 no such audit, 404 "That product and person are not part of this audit.", 413 body over 64 KB, 400 bad body, 500. No rate limit.

### `DELETE /api/audits/[id]/overrides/[key]`

Removes the human decision for one cell.

Success: **200** `{ "audit": Audit }`.

Errors: as for `PUT`, without the body errors.

### `GET /api/audits/[id]/export?format=csv|json`

`format` defaults to `csv`. Works for the sample ids.

Success: **200** with `content-type` `text/csv` or `application/json`, and `content-disposition: attachment; filename="liar-liar-attire-<id>.<format>"`. One row per finding of each finished product run, and one row for each try that failed or has not finished. The columns `Try` and `Try status` tell them apart. The mode is written out in full on each row.

Errors: 400 bad id, 400 "Choose csv or json for the export.", 404 no such audit, 500.

## Pictures

### `GET /api/images/[hash]`

Serves a stored audit picture by its SHA-256 (64 lowercase hex characters). Shopper photos and live results are never served here.

Success: **200** with the bytes as stored, `content-type` `image/jpeg` or `image/png`, `cache-control: public, max-age=31536000, immutable`.

Errors: 400 "That picture address is not valid.", 404 "We could not find that picture." (for a missing picture and for a private one alike), 500.

### `GET /api/people/[id]/photo`

The start photo for a sample person (`m1` to `m5`, from `assets/plates`) or a test photo (`p1` to `p5`, from `assets/people`). On the computer where `live-check --photo` ran, it also serves the photos added there (`own-<name>`), with `cache-control: private, no-store`. Anyone who can open the app can see them, so do not copy `own-photos` to a public server.

Success: **200** `image/jpeg`, `cache-control: public, max-age=86400`.

Errors: 404 "There is no such person in the photo set.", 500.

### `GET /api/shirt?design=&format=&download=`

The test shirt. `design` is `blocks` (default), `grid`, `stripes` or `plain`. `format` is `svg` (default) or `json`. `download=1` adds `content-disposition: attachment; filename="test-shirt-<design>-v<version>.<format>"`.

Success: **200** SVG (`image/svg+xml`), or JSON `{ "shirtVersion": string, "design": ShirtDesign }`. `cache-control: public, max-age=3600`.

Errors: 400 "Choose a shirt design and svg or json.", 500.

## Live try-ons for shoppers

These spend Clothsy credits. See `credits.md` for how the ledger protects them.

### `GET /api/live`

Success: **200** `{ "available": boolean, "reason": string, "leftToday": number }`. The reply never mentions the key.
- Off: `available: false`, "Live try-ons are turned off here.", `leftToday: 0`.
- On, with tries left today: `available: true`, "Live try-ons are on.", and the number left for the whole installation today.
- On, none left: `available: false`, "Today's live try-ons are used up. Please come back tomorrow.", `leftToday: 0`.

Errors: 500.

### `POST /api/live`

Body: `multipart/form-data` with `photo` (a file), `productId`, `adult="yes"` and `consent="yes"`.

Checks run in this order, and every free check comes before the paid call:
1. Expired tries are deleted. Every live route does this, at most once a minute.
2. 403 `bad-request` for a wrong origin.
3. 503 `live-off` "Live try-ons are turned off here." when live try-ons are off.
4. 429 `too-many-requests` when this client has made 3 in the last 24 hours.
5. 429 `too-many-requests` when the installation has used its 10 for this UTC day. `retryAfter` is the seconds until the next UTC day.
6. 413 `too-large` "That photo is too big. Please use one under 12 MB." when the body is over 12 MB plus 64 KB for the form.
7. 400 `bad-request` "Please send the form from the try-on page." when it is not a readable multipart form.
8. 400 `consent-needed` unless `adult` and `consent` are both exactly `yes`.
9. 400 `bad-request` "Please pick a product from this shop." or "Please choose a photo."
10. 413 `too-large` when the photo is over 12 MB.
11. The photo is decoded and re-encoded (`prepareUpload` in `server/images/prepare.ts`): JPEG or PNG by content, at least 256 px on the short side, at most 40,000,000 pixels, shrunk to 1600 px on the long side, saved as JPEG with no metadata, at most 4 MB. A refusal is 400 `bad-image` with a plain message, or 413 `too-large`.

Success: **201** `LiveTry`:

```json
{
  "id": "try-<24 hex>",
  "productId": "harbor-stripe-tee",
  "createdAt": "<ISO time>",
  "deleteAfter": "<createdAt + 24 hours>",
  "state": { "status": "running" }
}
```

`state` can also be `{ "status": "failed", "failure": Failure }` or `{ "status": "done", "image": "/api/live/<id>/image", "source", "latencyMs", "reading" }`.

The installation's daily allowance is given back only when it is certain that no credit was charged, and only to the day it was taken from. The per-client allowance is not given back.

Errors: as listed above, and 500.

### `GET /api/live/[id]`

Reads one try. If it is running, it asks Clothsy once. After a temporary failure the try stays running with the same paid try-on, for up to 30 minutes after it started.

Success: **200** `LiveTry`.

Errors: 400 "That try-on address is not valid." (the id must be `try-` and 24 lowercase hex characters), 404 "This try-on is not here. It may have been deleted, or its 24 hours are up." An expired try is deleted when it is read. 500.

### `DELETE /api/live/[id]`

Deletes the shopper's photo, the result and the record. See `credits.md` for what happens in the ledger.

Success: **204**, also when the try did not exist.

Errors: 403 wrong origin, 400 bad id, 500.

### `GET /api/live/[id]/image`

Success: **200** with the result bytes, `cache-control: private, no-store`.

Errors: 400 bad id, 404 when the try is gone, expired or not done, 500.

## The gate: how a shop uses it

### `GET /api/gate?audit=<id>&product=<id>&person=<id>`

A shop page asks this before it shows a try-on. It always answers **200**, even on its own errors. When it cannot vouch for a preview, it says `"photo"`. It has no rate limit and no origin check, and it sends no CORS headers.

Reply (`GateReplySchema`):

| Field | Meaning |
|---|---|
| `show` | `"preview"`: show the try-on. `"caption"`: show it with the caption. `"photo"`: show the normal product photo. |
| `image` | Address of the try-on picture, or `null`. For the sample audits it is `/sample/<hash>.jpg`. Otherwise it is `/api/images/<hash>`. With several tries it is the one that looked worst, the same one the evidence page opens with. |
| `caption` | The text to show with a `"caption"` answer, otherwise `null`. |
| `label` | Always shown with the try-on: `"Simulated try-on"` for simulated audits, `"AI-generated try-on"` otherwise. |
| `mode` | `simulated`, `replay`, `live`, or `null` when there is no audit. |
| `reason` | For the shop's own logs. Not for shoppers. |
| `decidedBy` | `"checker"` (our verdict), `"person"` (a human override) or `"nobody"`. |

How the answer is chosen (`answer()` in `server/routes/gate.ts`):
1. A missing or bad parameter, an unknown audit, or a pair that is not in the audit: `photo`.
2. A human override of "Check by hand": `photo`, decided by `person`.
3. No finished try for the pair yet, or every try failed: `photo`.
4. Any other human override: "Safe to show" gives `preview`, "Show with a warning" gives `caption`, decided by `person`.
5. Some tries of the pair still running: `photo`.
6. Our verdict: "Check by hand" gives `photo`, "Show with a warning" gives `caption`, "Safe to show" gives `preview`, decided by `checker`.

The caption comes from the verdict, such as "AI preview. The color may look different in person." When there is none, it is "AI preview. Details may differ from the real garment."

Example with a real sample audit:

```
GET /api/gate?audit=sample-first&product=harbor-stripe-tee&person=m2
```

`mode` is `"simulated"`, `label` is `"Simulated try-on"`, and `image` (when not null) starts with `/sample/`. `show`, `caption` and `reason` come from the stored findings for that pair.

### `TryOnGate`

`src/ui/try-on-gate.tsx` is a client component that wraps the shop's normal product photo:

```tsx
import { useCallback } from "react";
import type { GateReply } from "@/shared/api";
import { TryOnGate } from "@/ui/try-on-gate";

export function ProductPicture() {
  const log = useCallback((reply: GateReply | null) => console.info(reply?.reason ?? "no answer"), []);
  return (
    <TryOnGate audit="sample-first" product="harbor-stripe-tee" person="m2" describe="Harbor Stripe Tee on Person B" onAnswer={log}>
      <img src="/your-product-photo.jpg" alt="Harbor Stripe Tee" />
    </TryOnGate>
  );
}
```

`src/ui/shop-try-on.tsx` uses it this way on the sample shop pages.

Props:
- `audit`, `product`, `person`: the three gate parameters.
- `describe`: alt text for the try-on. The component puts the label in front, as in "Simulated try-on: Harbor Stripe Tee on Person B".
- `children`: the normal product photo. It shows first, and it stays when the answer is `photo`.
- `onAnswer`: optional. Gets the reply, or `null` when there was no usable answer. It is in the effect's dependency list, so pass a stable function (for example with `useCallback`). A new function on every render asks the gate again.
- `patience`: milliseconds to wait, default 5000.

The product photo stays when the gate answers `photo`, answers late, returns a non-200 status, returns a body that does not match the schema, or cannot be reached. If the try-on picture fails to load, the product photo comes back. With a preview, the component shows the label in a corner and the caption, if any, along the bottom.

Limits of the component as written:
- It fetches the relative path `/api/gate`, and the image addresses in the reply are relative too. It works on pages that this app serves. A shop on another origin must proxy these paths to this app, because the gate sends no CORS headers.
- It uses this app's Tailwind classes (`stamp`, `bg-warn-wash`, `text-warn-ink`). A shop that copies it needs its own styles for those.
