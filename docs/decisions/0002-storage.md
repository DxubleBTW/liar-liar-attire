# 0002: Storage

## Context

Audits, their pictures, the credit ledger, shopper try-ons and the daily live cap must survive a restart. The web app and the command-line tools must see the same data: `live-check` writes live audits that the web app shows, and both use one ledger.

## Choice

One `Store` interface (`src/server/store/memory-store.ts`) with two parts, defined in `src/server/contracts.ts`:

- `BlobStore`: picture bytes, stored unchanged under their own SHA-256.
- `RecordStore`: small JSON records by collection and id. `update()` reads, changes and writes one record "with no other update() on it in between."

Two versions exist:

- `createFileStore()` (`store/file-store.ts`) keeps files on local disk under `DATA_DIR`, or `./.data` when it is unset. The app uses this one through `getStore()`. The tools call it directly.
- `createMemoryStore()` has "the same behaviour as the file store" and is "used by tests and short-lived tools."

The credit ledger is one record, `ledger/credits`.

Reasons visible in the code:

- The interfaces are the seam: "Nothing else in the app talks to Clothsy or the disk."
- Try-on results "are checked but never changed, because they are stored as evidence." Naming by hash means one picture can belong to several audits and to the ledger. `engine.remove()` checks both before it deletes a picture.
- Writes go to a temp file and are then renamed into place, "so a reader never sees half a file."
- `update()` holds an in-process lock and a lock file "across processes."
- The ledger is one record, and every change goes through `update()`, "so a repeat, a retry or a second process can never pay twice for the same key."
- A record that does not parse stops the ledger or the daily cap instead of starting over. For the cap, the comment says "a silent reset would hand out a fresh day's allowance."

Why files on local disk and not a database or object store: Reason not recorded.

## What we gave up

- Every process must see the same disk. The lock files only work there.
- A lock older than 30 seconds is treated as crashed. A writer gives up after waiting 10 seconds.
- Each ledger change rewrites the whole ledger record.
- `list()` reads a folder. Deleting an audit reads every other audit.
- On hosts whose disk does not persist, nothing survives. The public site uses its own store for that reason. See `../deploy-cloudflare.md`.

## When to change it

- When the app runs on more than one machine, or on a host whose local disk does not persist.
- A replacement must keep the same guarantees: blobs named by SHA-256 and returned only when the bytes still match, and an `update()` that is atomic across every instance and every tool that shares the data.
