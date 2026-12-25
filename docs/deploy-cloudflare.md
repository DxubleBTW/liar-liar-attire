# Put the public site on Cloudflare

The public site runs on Cloudflare's free plan. It has the sample checks, the saved Clothsy results, the shop and the free practice checks. It cannot buy a try-on: it has no key and no budget, and live try-ons are switched off.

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
```

`preview:cloudflare` runs the site in Cloudflare's own runtime at http://localhost:3310. The browser tests use that address, so `npm run test:e2e` tests this build while the preview runs. Stop it before you deploy.

The name of the site and its settings are in `wrangler.jsonc`.

## How it runs

| Part | What it does |
|---|---|
| Static files | Pictures and scripts. Cloudflare serves them without running our code |
| `cloudflare/worker.ts` | Passes everything else to one Durable Object, and fills in the visitor's address for the limits |
| `Site`, one Durable Object | Runs Next.js and the checker, and keeps the checks in its own SQLite database |

One object is on purpose. The free plan gives a plain Worker 10 ms of computing per request, and reading one picture takes longer. A Durable Object gets 30 seconds. One object also means that every visitor sees the same checks and one set of limits.

Two parts differ from the version on your computer:

- **Pictures.** `sharp` cannot run on Cloudflare, so `src/server/images/jpeg-wasm.ts` reads and writes JPEG with a WebAssembly build of MozJPEG. We ran both versions on the two sample checks, five people each. All 80 readings had the same findings.
- **Storage.** `src/server/store/sql-store.ts` replaces the file store. It deletes a check and its pictures after 7 days, and keeps at most 500 MB of pictures. The new-check page tells visitors about the 7 days.

The app refuses to turn on live try-ons with a store that forgets, because the credit ledger has to last.

## Limits

- The free plan allows 100,000 requests a day for the whole account. When they are used up, the site stops until the next day. It does not send a bill.
- Visitors can start 10 checks an hour each.
- The per-visitor limits live in memory. They start again when the object restarts.
