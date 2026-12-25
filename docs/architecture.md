# Architecture

Liar Liar Attire checks AI try-on pictures before a shop shows them. An audit puts each product on each person. It also puts a numbered test shirt on the same people, so the app knows exactly what an honest picture should show. Every result is measured, and each product and person pair gets one verdict: "Safe to show", "Show with a warning" or "Check by hand".

## Folders

| Folder | What it does |
|---|---|
| `src/app` | Next.js pages, plus the HTTP routes in `src/app/api`. Each route file sets `runtime = "nodejs"` and calls a handler in `src/server/routes`. |
| `src/server` | Everything that touches the disk or the network. `app.ts` builds the store, engine, live try-ons and limits. `app-instance.ts` keeps one app per process. `engine.ts` runs audits. `ledger.ts` guards paid credits. `live-tries.ts` runs one shopper try-on. `providers/` holds the three try-on sources. `store/` holds the file store, the memory store and the SQL store. `platform.ts` lets a host bring its own store, JPEG code and files. `images/prepare.ts` is the only way outside image bytes get in. `net/safe-fetch.ts` downloads result pictures. `clothsy/contract.ts` describes the Clothsy API. |
| `src/core` | Pure logic with no disk or network. `domain.ts` holds every schema. `detector/` reads the test shirt. `product/` reads a product, using the test shirt on the same person as a ruler. `shirt/` defines the test-shirt designs. `verdict.ts` turns findings into a verdict. `audit.ts` builds the product-by-person matrix, compares two audits and builds export rows. |
| `src/sim` | The known-lie simulator. It prints a garment onto one of five photos of a plain T-shirt, with the folds and light of that photo, with or without lies we inject. |
| `src/catalog` | Halfmoon Supply, a made-up shop with six products. Their prints are drawn by code. |
| `src/sample` | The three audits that ship with the app, and the scenario behind the simulated ones. `sample-first` and `sample-update` are simulated. `clothsy-real` holds the real results from `assets/replay`, read by today's checker. `npm run build:sample` makes all three, and their pictures are in `public/sample`. |
| `src/shared/api.ts` | Request and reply schemas that pages and server both import. |
| `cloudflare` | The public site: a small Worker in front of one Durable Object that runs the app. See `deploy-cloudflare.md`. |
| `src/ui` | React components, including `TryOnGate` (`try-on-gate.tsx`) for shops. `film/` is the first page: its words, the scroll steps and the 3D stage, which loads after the words. A computer without a graphics chip gets the pictures in `public/home/stills`, made by `npm run build:stills`. |
| `src/cli`, `scripts` | Command-line tools. Each `scripts/*.ts` file is an entry point that calls `src/cli`. The paid tools are `first-live-test` and `live-check`. `save-replay` copies a live audit into the replay pack. `check:audit` is a check for a shop's CI. |
| `eval` | Offline scoring of the detector on simulated pictures from separately written generators. Summaries are in `eval/results`. These numbers describe our checker on simulated pictures. The real Clothsy pictures are described in `real-try-ons.md`. |
| `tests` | Vitest tests. `tests/support/clothsy-simulator.ts` is a local stand-in for the Clothsy API, used only by tests. |
| `docs/pictures`, `public/pictures` | The drawings for the README and the project page. `npm run build:project-page -- <address of the site>` takes screens of the site and runs `diagrams.py`, which draws everything with a pen on white paper. It needs Python 3, Google Chrome and the Segoe Print font from Windows. The test counts come from `eval/results`, and the real try-on comes from `assets/replay`. |
| `assets/people` | Five test photos, `p1` to `p5`. `sources.json` records the source and SHA-256 of each photo. |
| `assets/plates`, `assets/base` | The photos our simulator dresses. `assets/base/sources.json` records where the blank shirts come from. `scripts/plates/make.py` turns each one into a "plate": for every pixel of the shirt, which point of the flat garment sits there and how much light falls on it. |
| `assets/garments` | The pictures of the products and the test shirt that we send to a try-on engine. `npm run build:garments` draws them from the same shapes the checker compares with, and adds folds and shade. A changed file has a new hash, so its try-ons are bought again. |

## How one check runs

1. `src/ui/new-check.tsx` sends `POST /api/audits`. `createAudit` in `src/server/routes/audits.ts` checks the body and calls `engine.create()`.
2. `engine.create()` in `src/server/engine.ts` saves the audit with every run queued. Each person gets the test shirt (`blocks`), the plain control shirt when asked for, and each product once per repeat.
3. While any run is queued or running, `src/ui/audit-view.tsx` sends `POST /api/audits/[id]/advance` 400 ms after each reply. The route lets the engine work for 4 seconds (`ADVANCE_MS`). After that it starts nothing new.
4. `engine.advance()` gets the provider for the audit's mode from `app.ts`. It checks running tickets first. Then it claims ready runs, one atomic store update each. A product waits until the test shirt on the same person has finished or failed. At most 4 runs are in flight (`IN_FLIGHT`).
5. For each claimed run, the engine loads the person photo (`photos.ts`) and the garment picture (`garments.ts`), then calls `provider.start()`.
6. When a picture comes back, the engine stores the bytes unchanged under their SHA-256 and calls `measure()` in `src/server/measure.ts`. A test shirt goes to `readTestShirt()` in `core/detector/read-shirt.ts`. A product goes to `readProduct()` in `core/product/read-product.ts`, with a calibration from the test shirt on the same person. The resulting `Reading` is saved on the run.
7. Verdicts are not stored. `cell()` in `core/audit.ts` calls `decide()` in `core/verdict.ts` every time an audit is shown, exported, checked by `check:audit` or asked about through `/api/gate`. A human override saved on the audit wins over our verdict.

Live audits follow the same engine steps. `src/cli/live-check.ts` drives the ones from the command line. The page drives a judge check, and on the public site `cloudflare/finish-later.ts` does too, so it finishes with no page open.

```mermaid
flowchart TD
  A["new-check.tsx: POST /api/audits"] --> B["engine.create(): every run queued"]
  B --> C["audit-view.tsx: POST /api/audits/[id]/advance"]
  N["cli/live-check.ts, after a typed yes"] --> D
  C -->|simulated or replay| D["engine.advance(): provider picked by audit.mode"]
  D --> E["providers/simulated.ts: prints onto a sample photo, free"]
  D --> F["providers/replay.ts: reads assets/replay, free"]
  D --> G["providers/live.ts: ledger first, then Clothsy"]
  E --> H["store.blobs.put(): bytes kept unchanged"]
  F --> H
  G --> H
  H --> I["measure(): readTestShirt or readProduct"]
  I --> J["Reading saved on the run"]
  J -->|runs still waiting| C
  J --> K["core/audit.ts cell() calls core/verdict.ts decide()"]
  K --> L["Safe to show, Show with a warning, Check by hand"]
  L --> M["/api/gate, audit pages, export, check:audit"]
```

## The three modes

Each audit has one `mode` (`MODES` in `core/domain.ts`). Every finished run records a `source` with its mode.

- **Simulated.** `providers/simulated.ts` prints the garment onto the sample photo, with the lies that `sample/scenario.ts` asks for. It never calls Clothsy and costs nothing. Its latency is our drawing time. Both sample audits are simulated.
- **Replay.** `providers/replay.ts` plays back real Clothsy results that `save-replay` copied into `assets/replay`. It never calls Clothsy and costs nothing. Each run keeps the original `tryOnId`, `capturedAt` and latency. `App.replay.summary()` (from `summary()` in `replay-pack.ts`) lists the products and people with intact saved files. A person counts only when the pack holds their `blocks` test shirt. When the summary is not null, the new-check page offers "Saved Clothsy results" and starts a replay audit. A broken index logs one warning and the page shows only the pretend engines. The same pack feeds the shipped audit `clothsy-real`.
- **Live.** `providers/live.ts` calls Clothsy through the `clothsy-ai` SDK. Every paid call needs a ledger reservation first. See `credits.md`.

How they are kept apart:

- `createApp()` in `app.ts` picks the provider from `audit.mode`. For live audits it returns null, except for a judge check (an id that starts with `judge-`) when judge checks are switched on.
- `POST /api/audits` accepts `mode: "simulated"` with the sample people only, or `mode: "replay"` with only the products, people and number of tries the replay pack holds and no plain shirt (`NewAuditSchema`). It accepts `mode: "live"` only with the judge code, for one test photo and at most two products (`server/judge-checks.ts`).
- `POST /api/audits/[id]/advance` returns any other live audit unchanged. Those are created and advanced by `live-check`, which shows the cost and waits for a typed "yes".
- Shopper try-ons (`POST /api/live`) get a live provider only when `LIVE_TRYON_ENABLED` is exactly `yes`, `CLOTHSY_API_KEY` is set and `LIVE_CREDIT_BUDGET` is a whole number. Otherwise the route answers 503.
- The gate labels simulated pictures "Simulated try-on" and everything else "AI-generated try-on". Exports write the mode out in full (`core/export.ts`), and `check:audit` prints a note on simulated audits.

## Where data is stored

- **`DATA_DIR`, or `./.data` when it is unset** (`getStore()` in `server/store/index.ts`, `createFileStore()` in `server/store/file-store.ts`):
  - `blobs/<sha256>.jpg|png`: picture bytes, named by their SHA-256.
  - `records/<collection>/<id>.json`: JSON records. The collections in use are `audits`, `ledger` (one record, `credits`), `live-tries`, `private-blobs` (markers for shopper photos and results) and `daily-caps` (`live-tries` and `judge-credits`) and `audit-keys` (who may change an audit, as SHA-256 only).
  - `live/first-test/`: the photos, results and `report.html` that `first-live-test` writes.
- **`assets/replay/`**: `index.json` and `<sha256>.jpg|png`, written by `save-replay`.
- **`src/sample/data/*.json` and `public/sample/*.jpg`**: the sample audits, built by `scripts/build-sample.ts`.
- **The Durable Object's SQLite database**, on the public site only (`createSqlStore()` in `server/store/sql-store.ts`). It deletes records and pictures after 7 days, except the credit ledger, the daily counts and pictures we paid for.
- **Process memory only**: the per-client rate limiters, and caches of photos, garment pictures and test-shirt calibrations.

The file store writes to a temp file and renames it into place. `update()` uses an in-process queue and a lock file, so two processes on one folder do not interleave.
