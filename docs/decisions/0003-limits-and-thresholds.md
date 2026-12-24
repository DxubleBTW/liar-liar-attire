# 0003: Limits and thresholds

## Context

Two kinds of numbers decide what happens. Detector thresholds decide whether a picture changed. App limits decide how much work and spending one client or one installation may cause.

## Choice

**Detector thresholds** live in `src/core/detector/thresholds.ts`, "every number that decides an outcome ... with its reason." The file says: "Change a number, change the version: saved audits keep the version they were judged with." The current `THRESHOLDS_VERSION` is `2026-12-24.11`. Version 6 added the checks for changed digits, placement and other clothes after the first six real try-ons. Version 7 added the check that the top was put on at all. Version 8 came after the second real check of products: it reads the neckband on its own, compares the emblem's width and height with the product, lets a print sit up to 7 samples higher because the whole top rode up in every real try-on, and reads the outline against the untouched photo when fabric and wall look alike. Version 9 stops the shirt reader from taking a pale arm for white fabric. Before it, squares behind the arm of a light-skinned person counted as gone. A bright patch now counts as skin when its warm tint passes 0.025 (`SKIN_TINT` in `light.ts`): white fabric in the real try-ons stayed under 0.015, and the palest skin we drew starts near 0.028. Version 10 came after the first real person in a real room, whose test shirt came back as a skirt while the busy wall hid the shoulders. When the shoulders cannot be found, the reader now compares the upper chest with the original photo. If at least 85 percent of it is unchanged and not white (`OLD_TOP_SHARE` in `place.ts`), the shirt is not worn as a shirt. That share was 100 percent on the skirt and at most 8 percent on the two shirts worn well. Version 10 also links squares by their own two widths when a turned body makes one column much wider than the next (`lattice.ts`). Version 11 came after a striped top with ten stripes instead of eleven on a real person. The reader had said "All 11 stripes are there", because it skipped the count when the length was off and claimed the number anyway. It now counts down to the hem as it was drawn, and it names a number only when it counted one. A color line that sits up to 12 samples away from its place (`bandReach`) is now called moved, not redrawn. Each audit and each reading stores the version it was judged with.

**Product tolerances** live in `PRODUCT_LIMITS` in `src/core/product/read-product.ts`. The file says: "Tolerances for simulated pictures. These have not been validated on live results."

**App limits**, with the reason the code gives:

| Limit | Value | Where | Reason |
|---|---|---|---|
| New audits per client | 10 per hour | `app.ts` | Reason not recorded |
| Advance and retry calls per client | 120 per minute | `app.ts` | Reason not recorded |
| Shopper live try-ons per client | 3 per 24 hours | `app.ts` | Reason not recorded |
| Shopper live try-ons per installation | 10 per UTC day | `app.ts` | "for capping spend across the site" (`rate-limit.ts`) |
| Runs in flight per audit | 4 | `IN_FLIGHT`, `engine.ts` | "Clothsy allows more, but this keeps a mistake small." |
| Work per advance call | 4 s | `ADVANCE_MS`, `routes/audits.ts` | Short steps, "so a page can drive a long audit with short requests and a closed tab loses nothing" (`engine.ts`). The 4 s value: Reason not recorded |
| Pending before a temporary timeout | 5 min | `PENDING_LIMIT_MS`, `providers/live.ts` | Reason not recorded |
| Temporary problems before a run fails | 30 min | `TEMPORARY_LIMIT_MS`, `engine.ts` | The value: Reason not recorded. The comment says a retry after it still works because "Clothsy keeps a finished picture for 24 hours." |
| A claim counts as stale | 10 min | `STARTING_STALE_MS`, `engine.ts` | "Longer than any start (two uploads and a create, each with SDK retries)." |
| Poll interval in the tools | 2 s | `POLL_MS`, `cli/first-live-test.ts` | "Clothsy allows 60 polls a minute. One every 2 seconds keeps us well inside that." |
| Upload size | 12 MB | `MAX_UPLOAD_BYTES`, `images/prepare.ts` | Reason not recorded |
| Upload pixels | 40,000,000 | `MAX_INPUT_PIXELS` | Reason not recorded |
| Upload short side, at least | 256 px | `MIN_UPLOAD_SIDE` | Reason not recorded |
| Upload long side after shrinking | 1600 px | `MAX_UPLOAD_SIDE` | Reason not recorded |
| Prepared photo size | 4 MB | `MAX_PREPARED_BYTES` | Reason not recorded. It equals `CLOTHSY_LIMITS.maxImageBytes`, but the code does not link the two. |
| JSON body size | 64 KB | `MAX_JSON_BYTES`, `server/http.ts` | Reason not recorded |
| Shopper try kept for | 24 hours | `LIVE_TTL_MS`, `live-tries.ts` | Reason not recorded |
| Result download | 12 MB, 15 s | `safe-fetch.ts` | Reason not recorded |
| Measuring size | 1536 px | `MEASURE_SIDE`, `measure.ts` | "Bigger pictures cost time and add nothing." |
| Keys a rate limiter remembers | 10,000 | `MAX_KEYS`, `rate-limit.ts` | Reason not recorded |
| Gate patience in `TryOnGate` | 5000 ms | `try-on-gate.tsx` | Reason not recorded |
| Credit plan | 6, 30, 30, 14, 20 | `CREDIT_PLAN`, `contracts.ts` | `first-test` is 6 because `first-live-test` sends 3 designs on 2 people. The other values: Reason not recorded |

## What we gave up

- The product tolerances are tuned on simulated pictures and on real try-ons of three people. The real ones helped set the limits, so they are not a test of them.
- Per-client limits are kept in memory. They reset on restart, and each process counts on its own.
- Without `TRUST_PROXY=yes`, every client shares one key and so shares every per-client limit.
- Changing a threshold means changing the version. Older audits keep their old readings.

## When to change it

- Product tolerances: once real Clothsy results exist in the replay pack and can be measured.
- Per-client limits: when the app runs as more than one process or instance.
- The upload limits: when the host's request body limit is lower than 12 MB. See `../deploy-vercel.md`.
