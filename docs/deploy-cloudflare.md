# Put the public site on Cloudflare

The public site runs on Cloudflare's free plan. It has the sample checks, the saved Clothsy results, the shop and the free practice checks. As deployed it cannot buy a try-on, because it has no key. `npm run live:on` adds one for judges, inside a hard limit.

## Deploy

OpenNext copies every value from `.env` files into the files it uploads. Build from a clean copy that has no `.env`, never from the folder you work in. `npm run build:cloudflare` stops when it finds an `.env` or `.dev.vars` file.

You need a Cloudflare account and one sign-in with `npx wrangler login`.

```bash
git clone . ../liar-liar-attire-site
cd ../liar-liar-attire-site
npm ci
npm run build:cloudflare
npm run preview:cloudflare
npx wrangler deploy
cd .open-next/address && npx wrangler pages deploy
```

`preview:cloudflare` runs the site in Cloudflare's own runtime at http://localhost:3310. The browser tests use that address, so `npm run test:e2e` tests this build while the preview runs. Stop it before you deploy. To test the site that is online, set `E2E_URL` to its address first. Each run starts a few of the 10 checks a visitor gets per hour.

The first deploy puts the site itself online, with the settings in `wrangler.jsonc`. The second puts its address online, with the settings in `cloudflare/address/wrangler.jsonc`. When you use another name, change `ADDRESS` in `cloudflare/site-address.ts` and `metadataBase` in `src/app/layout.tsx` too.

## Live try-ons for judges

```bash
npm run live:on
```

This asks you to type `yes`. It then sends the key from your `.env` and a new private code to Cloudflare as secrets, and prints a link that ends in the code. It never prints the key. Whoever opens the link can start small live checks on our own test photos. Browsers do not send the part of an address after `#` to a server, so the code stays out of request logs.

- The site can use at most 15 credits ever, and 8 on one day. Both numbers hold for all judges together.
- Running the command again makes a new code. The old link then stops working.
- `npm run live:off` deletes both secrets. The site then cannot spend anything.

To try the whole flow without a credit, run `npm run preview:judge` after a build. It starts the same site at http://localhost:3310 with a pretend Clothsy and the code `PREVIEW-ONLY-CODE`. The browser test for it runs with `E2E_JUDGE=yes E2E_URL=http://localhost:3310 npx playwright test judge-check`.

## How it runs

| Part | What it does |
|---|---|
| `cloudflare/address`, on Cloudflare Pages | The front door at https://liar-liar-attire.pages.dev. It serves the pictures and scripts, and hands every page to the Worker. The Worker's own address sends visitors here |
| `cloudflare/worker.ts` | Passes everything else to one Durable Object, and fills in the visitor's address for the limits |
| `Site`, one Durable Object | Runs Next.js and the checker, and keeps the checks in its own SQLite database |

One object is on purpose. The free plan gives a plain Worker 10 ms of computing per request, and reading one picture takes longer. A Durable Object gets 30 seconds. One object also means that every visitor sees the same checks and one set of limits.

Two parts differ from the version on your computer:

- **Pictures.** `sharp` cannot run on Cloudflare, so `src/server/images/jpeg-wasm.ts` reads and writes JPEG with a WebAssembly build of MozJPEG. We ran both versions on the two sample checks, five people each. All 80 readings had the same findings.
- **Storage.** `src/server/store/sql-store.ts` replaces the file store. It deletes a check and its pictures after 7 days, and keeps at most 500 MB of pictures. The new-check page tells visitors about the 7 days. It never deletes the credit ledger, the daily counts or a picture we paid for.
- **Finishing alone.** `cloudflare/finish-later.ts` sets an alarm that moves a judge check forward every 3 seconds until it is done, also when its page is closed. Clothsy keeps a finished picture for 24 hours only.

Shoppers cannot try on their own photo there. Their photos are private, and a store that forgets by itself would also forget which pictures are private.

## Limits

- The free plan allows 100,000 requests a day for the whole account. When they are used up, the site stops until the next day. It does not send a bill.
- Visitors can start 10 checks an hour each.
- The per-visitor limits live in memory. They start again when the object restarts.
