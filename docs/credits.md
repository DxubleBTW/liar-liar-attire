# Credits

Simulated and replay try-ons are free. Only live try-ons through Clothsy cost credits. Three places start them:

- The command-line tools `npm run first-live-test` and `npm run live-check`. They show the cost and spend nothing until a person types "yes" at a terminal (`confirmSpend` in `src/cli/live-session.ts`).
- Shopper try-ons through `POST /api/live`, when live try-ons are switched on. A store that forgets by itself, such as the one on the public site, keeps them off.
- Judge checks: `POST /api/audits` with `mode: "live"` and the private code in `LIVE_CHECK_CODE`. See "Judge checks" below.

All three go through `createLiveProvider()` in `src/server/providers/live.ts`. Every paid create holds a reservation in the credit ledger (`src/server/ledger.ts`) first.

## The ledger

All entries live in one record, `ledger/credits`. Every change goes through `records.update()`, so reading the entries, checking the budget and writing the change are one step. If the record does not match its schema, every ledger call throws. Nothing can be spent until someone fixes the file by hand.

Each entry is keyed by `requestKey()` (`providers/request-key.ts`): the SHA-256 of `["v1", person photo hash, garment picture hash, title, repeat]`. The same photos, title and repeat share one entry, whichever person id, garment id or purpose asks.

A recheck with `live-check --round N` adds the round to the end of that list when N is 2 or more, so every picture is bought again. Round 1 keeps exactly the key it always had, so older ledgers and replay packs stay valid. The round is also in the audit id from round 2 on (`live-<hash>-r2`), and `--baseline <audit id>` names the live audit the recheck is compared with. `save-replay` refuses a round above 1, because replay only looks up round 1 keys.

### States

| State | Meaning | Counts as used |
|---|---|---|
| `reserved` | A create may have gone out and may be charged. | yes |
| `spent` | Finished. The result picture is saved. The next identical request gets this picture with no network call. | yes |
| `refunded` | Failed without cost. | no |
| `discarded` | Paid, but its picture was deleted on purpose. | yes |

An entry also keeps `retired`: earlier paid attempts whose pictures were discarded. Each one still counts.

### Attempts and the Idempotency-Key

The key sent to Clothsy is `idempotencyKey(key, attempt)` in `server/contracts.ts`: `lla-<first 48 characters of the key>-<attempt>`. Attempts start at 1. Clothsy returns the same try-on when a key is reused (`ReplayedTryOnSchema` in `server/clothsy/contract.ts`), so a new try after a failed try-on needs a new attempt.

`reserve()` on a refunded or discarded entry returns `fresh`. It raises the attempt only when the last attempt had a try-on id. If nothing is known to have started, it uses the same attempt and so the same key, because a create from another worker may still be on its way.

### One paid try-on, step by step

1. `reserve()`. When the total budget or the purpose's share is used up, the try fails as `budget-blocked` and no request is sent.
2. If the entry already has a result, that saved picture is returned. If it already has a try-on id, that try-on is polled.
3. Otherwise two images are uploaded and a try-on is created with the Idempotency-Key.
   - An upload fails on a fresh attempt: refund. If another worker attached a try-on in the meantime, this call carries on with that try-on instead.
   - The create is refused with a 4xx on a fresh attempt: refund (`surelyNotStarted` in `live-failures.ts`). Two cases keep the credit counted instead. If a second worker joined the attempt (`joined` on the entry), that worker's create may still be on its way. If the SDK client may retry, an earlier try may have been charged.
   - Any other create error, such as a dropped connection or a 5xx: the reservation stays. The next start sends the same key.
4. The try-on id is attached to the attempt (`attachTryOn`).
5. Each check polls once. Still pending after 5 minutes (`PENDING_LIMIT_MS`): a temporary `timeout`, and the ticket stays good. Finished as failed: that attempt is refunded. Finished: the picture is downloaded from an allowed https host, checked, stored unchanged and the entry is settled as `spent`.

The SDK never retries on its own. `createClothsyClient()` in `providers/live.ts` sets `maxRetries: 0`, because a retry inside the SDK could hide a charge behind a later refusal.

## What is never paid twice

- A repeat of the same request while its entry is `reserved` or `spent`.
- Two identical starts at the same moment in one process. They join one running step (`joinRunning`).
- Two processes on one store. `reserve()` runs inside the store's update lock.
- A create whose connection dropped. The reservation stays and the same key is sent again.
- A worker whose upload fails while another worker's create for the same entry is on its way.
- A try-on that timed out, or whose picture failed to download for a temporary reason. A later check collects it.
- An audit run that failed as retryable after 30 minutes (`TEMPORARY_LIMIT_MS` in `engine.ts`). `retry` resumes the same try-on.
- A rerun of `first-live-test` or `live-check`. Finished pairs are reused, and a second `live-check` puts runs that failed as retryable back in the queue with `retry`. Failures that cannot be retried are listed with their reason and left alone.

A new credit is used only for a new key, for a new attempt after a refund, or for a new attempt after a discard.

### The price the tools show

`costOf()` in `server/cost.ts` returns `{ total, toPay, unsure }`. `toPay` is the most that can be charged: requests with no entry, a `refunded` entry, a `discarded` entry, or a `reserved` entry with no try-on id. `unsure` counts that last kind: a create may have reached Clothsy before the run stopped. If it did, the same Idempotency-Key costs nothing more, and the plan says so in one line. A `spent` entry, or a `reserved` one with a try-on id, is surely paid for.

The plan and the question show `toPay`. The question says "up to" when `unsure` is above 0. When `toPay` is 0 the tools say nothing will be spent and go on without a question. The budget check counts only `toPay - unsure`, because the ledger already counts unsure entries as used.

`live-check` also says how many pictures in the plan are reused from earlier checks and when the oldest was made.

## Judge checks

A judge with the private code can start small live checks in the browser (`server/judge-checks.ts`). Each check dresses one of our own test photos in the test shirt and in one or two products, so it uses at most 3 credits. No visitor's photo is ever sent.

- The option is offered only when live try-ons are on, there is a key and a budget, and `LIVE_CHECK_CODE` has at least 12 letters and digits.
- `allow()` sets the day's credits aside before the check is saved, all or nothing. Pictures that are already paid for cost nothing, so a repeat of an earlier check is free.
- The ledger's budget stays the hard limit. Two checks that both fit when they start still cannot pass it together.
- The open page moves the check forward, one step per check every 2.5 seconds at most. On the public site the server also takes the steps itself (`cloudflare/finish-later.ts`), so a closed page cannot lose a paid picture.
- A check cannot be deleted while Clothsy is making one of its pictures.

Tests: `api/judge-checks.test.ts` and `cloudflare/finish-later.test.ts`. `e2e/judge-check.spec.ts` runs the whole flow in Cloudflare's own runtime against a pretend Clothsy (`npm run preview:judge`).

## What is discarded on delete

A shopper's result is also the ledger's saved result for that request. Privacy wins over reuse (`createPrivateBlobs` in `server/live-tries.ts`):

- `DELETE /api/live/[id]`, or a try found past its 24 hours (`LIVE_TTL_MS`), runs `remove()`.
- The shopper's photo bytes are deleted once no other try holds them.
- For the result, every `spent` entry pointing to that picture is first marked `discarded`: the result is cleared, the try-on id is kept, and the credit still counts. Then the bytes are deleted and the record goes.
- The next identical request buys a new attempt with a new Idempotency-Key, after checking the budget again.
- A polled ticket whose entry is `discarded` is not downloaded again.
- A result that was paid for but could not be measured for a shopper is discarded the same way.
- The `private-blobs/<hash>` marker stays, so the same bytes coming back later are still private.

Expired tries are deleted when they are read, when any `/api/live` route runs its sweep, and every 10 minutes while the app runs (`app-instance.ts`). On a host that stops idle processes, nothing runs between requests.

Deleting an audit (`DELETE /api/audits/[id]`) does not touch the ledger. It keeps every picture the ledger still points to.

## Limits

| Limit | Value | Where |
|---|---|---|
| Total credits this ledger may ever count | `LIVE_CREDIT_BUDGET`. `.env.example` sets 100. Missing or not a whole number: live try-ons stay off in the web app, and the tools refuse to spend. | `app.ts`, `cli/live-session.ts` |
| Credits per purpose | The credit plan below | `CREDIT_PLAN` in `server/contracts.ts` |
| Shopper try-ons per client | 3 in any 24 hours, in memory | `app.ts` |
| Shopper try-ons per installation | 10 per UTC day, stored in `daily-caps/live-tries`. Given back when the try cost nothing. A damaged record lets nothing through. | `app.ts`, `server/rate-limit.ts` |
| Judge checks per installation | 8 new credits per UTC day, stored in `daily-caps/judge-credits`. A damaged record lets nothing through. | `JUDGE_DAILY_CREDITS` in `server/judge-checks.ts` |
| Judge checks on the public site, ever | 15 credits (`LIVE_CREDIT_BUDGET`) | `wrangler.jsonc` |
| Runs in flight per audit | 4 | `IN_FLIGHT` in `engine.ts` |
| Poll interval in the tools | `first-live-test`: one every 2 seconds. `live-check`: 2 seconds per running try-on between rounds of polls, at least 2 seconds, and never more than 45 polls in any minute. Clothsy allows 60 a minute for the whole account. | `POLL_MS` in `cli/first-live-test.ts`, `cli/poll-pace.ts` |
| Pending before a temporary timeout | 5 minutes | `PENDING_LIMIT_MS` in `providers/live.ts` |
| Temporary problems before an audit run fails as retryable | 30 minutes | `TEMPORARY_LIMIT_MS` in `engine.ts` |

## The credit plan

From `CREDIT_PLAN` in `src/server/contracts.ts`:

| Purpose | Credits | Used by |
|---|---|---|
| `first-test` | 6 | `first-live-test`: 3 test-shirt designs on 2 test photos |
| `calibration` | 30 | `live-check --purpose calibration` |
| `demo` | 30 | `live-check --purpose demo` |
| `products` | 14 | `live-check --purpose products` |
| `reserve` | 20 | every shopper try-on through `POST /api/live`, and `live-check --purpose reserve` |
| Total | 100 | the same as `LIVE_CREDIT_BUDGET=100` in `.env.example` |

Judge checks use `demo`. `live-check` accepts any purpose. The purpose is not part of the request key, so a finished pair is reused whichever purpose asks. Shopper try-ons always use `reserve`, so under this plan they can never count more than 20 credits in total.

## Failures

Each failure becomes a `Failure` with `kind`, `message`, `retryable` and `creditSpent` (`FAILURES` in `providers/live-failures.ts`). Test files are under `tests/`.

### Timeout

Clothsy still says pending after 5 minutes: kind `timeout`, retryable, credit counted, the entry stays `reserved` with its try-on id. An audit run stays running with the same ticket for up to 30 minutes after it started. After that it fails as retryable, and `retry` resumes the same try-on. A `TryOnTimeoutError` from the SDK also maps to a retryable `timeout`.

A shopper try keeps its ticket through temporary failures for up to 30 minutes after it started, and each `GET /api/live/[id]` checks again. After that it is shown as failed, and the credit stays counted.

Tests:
- `server/providers/live.test.ts`: "timeout then a later check still collects the result without paying again"
- `server/engine.test.ts`: "stays running when our five-minute patience runs out, and finishes later without paying again"
- `server/engine.test.ts`: "fails as retryable after the engine's limit, and retry resumes the same try-on instead of buying another"
- `server/providers/live-failures.test.ts`: "maps a TryOnTimeoutError to a retryable timeout"
- No test covers a shopper try that times out.

### Refusal

`PERSON_PHOTO_REJECTED` and `IMAGE_REJECTED` become `photo-refused`, and `GARMENT_REJECTED` becomes `garment-refused`. They are not retryable. On a fresh attempt the reservation is refunded and no credit is counted. Every other Clothsy error code has a fixed mapping in `BY_CODE`.

When Clothsy finishes a try-on as failed, that attempt is refunded (kind `failed`, retryable). The next start uses the next attempt and a new key.

A 4xx on an entry that is not fresh keeps the reservation, because an earlier create for it may have gone out. No test covers this case.

Tests:
- `server/providers/live-failures.test.ts`: "photo refused", "garment refused", and "maps %s from a create call" (one test per error code)
- `server/providers/live.test.ts`: "a failed try-on that is retried uses attempt 2 and a new idempotency key"

### Rate limit

Clothsy answers 429 on a create: kind `rate-limited`, retryable, refunded, no credit counted. An audit run fails as retryable, and `retry` sends the same key again. A 429 on an upload for a fresh attempt is refunded like any failed upload. A 429 on a poll is temporary: the ticket stays and the credit stays counted.

Our own limits answer 429 `too-many-requests` with `retry-after`.

Tests:
- `server/providers/live-failures.test.ts`: "rate limit" (on a create)
- `server/rate-limit.test.ts`: the `createRateLimiter` and `createDailyCap` tests
- `api/live.test.ts`: "allows 3 per client per day, telling clients apart only behind a trusted proxy" and "allows 10 per day for the whole installation"
- No test covers a 429 on an upload or on a poll.

### No credits

Clothsy answers 402 `INSUFFICIENT_CREDITS`: kind `no-credits`, not retryable, refunded, no credit counted.

Our own budget or plan is used up: kind `budget-blocked`, not retryable, and no request is sent. A shopper try gives the day's allowance back.

Tests:
- `server/providers/live-failures.test.ts`: "no credits" and "budget blocked makes zero requests"
- `server/ledger.test.ts`: "blocks a new key when the total budget is used up" and "blocks a new key when its purpose has used its planned credits"
- `api/live.test.ts`: "gives the allowance back when the try-on failed without cost"

### Expired result

The download answers 403, 404 or 410: kind `expired-result`, not retryable, credit counted. The entry stays `reserved` and is not refunded. It keeps the try-on id, so a later identical request polls that same try-on instead of buying a new one. An audit run with this failure cannot be retried (409).

An uploaded image id that expired before the create (`INVALID_IMAGE_ID`) becomes kind `failed`, retryable, and a fresh attempt is refunded.

A shopper try older than 24 hours is deleted when it is read, and the reply is 404.

Tests:
- `server/providers/live-failures.test.ts`: "expired result", and "maps %s from a create call" for `INVALID_IMAGE_ID`
- `api/live.test.ts`: "an expired try is deleted on read and replies 404" and "a new try clears out expired ones nobody read"

### Duplicate request

Same request key: the saved picture is returned, or the existing try-on is polled. Nothing new is paid. See "What is never paid twice".

Tests:
- `server/providers/live.test.ts`: "duplicate start pays once", "two starts at the same moment pay once", "a finished pair is reused with no network, whoever asks"
- `server/providers/live.test.ts`: "a stalled worker whose upload fails continues with the other worker's try-on instead of refunding it" and "never buys twice when one worker gives up while another worker's create is still on its way"
- `server/providers/live-failures.test.ts`: "connection drop on create does not refund and reuses the idempotency key"
- `server/ledger.test.ts`: "25 parallel calls for the same key give exactly one fresh" (in "parallel reserve on %s")
- `server/engine.test.ts`: "two engines with their own live providers on one store buy a paid run once and send it once"
- `cli/first-live-test.test.ts`: "a second run pays for nothing and reuses all 6 results"
- `cli/live-check.test.ts`: "a second run of the same plan sends nothing and asks nothing"

### Corrupt image

The result bytes fail `inspectResult()`: kind `bad-image` ("The finished picture was damaged, so we could not use it."), not retryable, credit counted. The entry stays `reserved` with no result, and nothing is stored.

A result that passes inspection but cannot be measured: the audit run fails as `bad-image`, with the credit counted for live runs, and the bytes stay in the store. A shopper try fails the same way, and its result is discarded and deleted.

A damaged shopper upload is refused with 400 `bad-image` before any paid call.

Tests:
- `server/providers/live-failures.test.ts`: "corrupt image"
- `audit/engine.test.ts`: "stores a result it cannot read as failed and goes on with the others"
- `api/live.test.ts`: "refuses a damaged photo, a missing photo and a non-image"
- No test covers a shopper result that cannot be measured.
