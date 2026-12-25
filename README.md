<img src="assets/icon.svg" width="64" height="64" alt="">

# Liar Liar Attire

**Catch AI try-on fibs before your customers do.**

Liar Liar Attire shows online clothing shops where AI try-on changes a garment, so they know which previews to show, label or hold back.

**[Open the live site](https://liar-liar-attire.pages.dev)**. No key, no sign-up. Scroll through the first page, then select **See a finished check**.

**[Watch the film](https://youtu.be/f4bnq2iIRFA)**, 2 minutes and 21 seconds.

![The home page. A white T-shirt with 28 numbered squares hangs in a dark blue room, next to the words "28 squares, one shirt".](docs/images/home.jpg)

Made for HackTheFashion Global'26, Try-On Commerce track. Built on the [Clothsy](https://clothsyai.fabricvton.com/docs/api) try-on API. Clothsy does not run or endorse this project.

> **What is real today.** The app, the checker and the paid-call protection work and are tested. On December 24, 2026 we made 31 Clothsy try-ons. [What they showed](#what-31-real-try-ons-showed) is below, and eight of the pictures are in the app. Every other picture and every accuracy number in this repo comes from our own simulators and says so.

## The problem

A try-on preview can look real and still be wrong. A stripe goes missing, a hem moves up, a logo melts. The shopper orders the garment in the picture and gets the one in the box. Today someone at the shop has to spot that by eye, for every product, on every kind of body, again after every engine update.

![One preview, held back. The green check top came back with wavy brown checks across the chest. The page marks the area, says "The print was redrawn" and tells the shop what to do.](docs/images/fib.jpg)

## How it works

![Six steps with small drawings: make, dress, read, compare, decide and check again. A line at the bottom says that a person looks when a check cannot be done, and that this never counts as a pass.](public/pictures/six-steps.jpg)

1. **Make a shirt with a known answer.** We draw a test shirt with 28 numbered squares in six colors. We drew it, so we know where every square belongs.
2. **Put it on different people.** The try-on engine dresses each person in the test shirt. We read which squares stayed, moved, changed or disappeared.
3. **Check the real products.** On the same person, the test shirt becomes the ruler and the color card for your products. We compare each preview with your own product drawing.
4. **Decide.** Each product on each person gets one of three verdicts, a plain reason and a next step.
5. **Check again.** Run the same check after an engine update, a new product or a new photo. The app shows what got better and what got worse.

| Verdict | What it means | What the shopper sees |
|---|---|---|
| Safe to show | Every check on the product matched | The preview |
| Show with a warning | Something small changed, or one check could not be done but the test shirt kept that detail on this person | The preview with a caption |
| Check by hand | Something big changed, a try is missing, or a check could not be done | Your normal product photo, until a person decides |

"Could not check" never counts as a pass.

## Run it

You need Node.js 22.9 or newer. You do not need a key.

```bash
npm ci
npm run dev
```

Open http://localhost:3000.

A one-minute tour:

1. Scroll the first page. One push is one scene. In the fourth scene, tap the three squares that changed.
2. Open **Sample check** in the menu. It holds 30 previews, 19 safe, 2 with a warning and 9 held back, compared with an earlier check.
3. Open the Orchard Check Top on Person D. The page shows both pictures, the changed area, the reason and what to do next.
4. Open **Sample shop** and pick Person D. The previews that passed turn over. The Orchard Check Top keeps its product photo.

Then open **Real check** in the menu. It holds eight pictures Clothsy made for us, unchanged, with our verdict on six previews and the time each one took.

To watch a check run from start to finish, select **Check a product** on the first page. It uses a pretend engine and costs nothing.

![A check of six products on five people. It lists what got worse and better since the last check, with the pictures from before and now.](docs/images/check.jpg)

## How often the checker is wrong

A second AI coding agent wrote two picture generators, A and B, without seeing how the checker works. We ran the checker on each one blind and kept the first results, good or bad. Then we fixed what they showed. After each later change to the checker we ran it once on scenes nobody had drawn before, and the table shows the latest of those runs.

| Simulated pictures | Fibs caught | Fibs missed | Honest pictures called a fib |
|---|---|---|---|
| Test shirt, first run, generator A | 125 of 160 (78%) | 11 of 160 (7%) | 16 of 40 (40%) |
| Test shirt, first run, generator B | 163 of 193 (84%) | 18 of 193 (9%) | 15 of 40 (38%) |
| Test shirt, today, generator B | 167 of 193 (87%) | 18 of 193 (9%) | 2 of 40 (5%) |
| Products, first run, generator B | 175 of 199 (88%) | 5 of 199 (3%) | 32 of 40 (80%) |
| Products, in the film, generator B | 188 of 198 (95%) | 0 of 198 (0%) | 4 of 40 (10%) |
| Products, today, generator B | 185 of 198 (93%) | 0 of 198 (0%) | 1 of 40 (3%) |

The rest went to a person. On December 25 we made the length check more careful, because a real test shirt had come back too short. That costs some catches: on the pictures from the film, today's checker catches 181 of 198 and sends the other 17 to a person. Scores also move with the scenes. On two older sets, today's code catches 174 of 195 and 167 of 193 shirt fibs, and 190 of 198 and 182 of 197 product fibs. Missing none of 198 does not mean it never misses: the run just before this one, on other new scenes, missed 1 of 199. By the last run we had studied generator B, so the last run tests new pictures, not a new kind of picture. These numbers describe our checker on simulated pictures. Real pictures may be harder. The **How we measure** page lists every check, its limit and its range of error.

Repeat the last run with these commands:

```bash
npx tsx eval/blind.ts shirts 7010 40
npx tsx eval/blind.ts products 7012 40
```

## What 31 real try-ons showed

On December 24, 2026 we sent 31 try-ons to Clothsy. That is far too few for a score, so read these as examples:

- With flat drawings of the clothes, the new top was not put on in any of six pictures. With pictures that look like shop photos, it was put on in all six.
- Small things slipped in the good ones. A grey neckband came out navy, a half-moon emblem came back 17% too wide, and a shirt with 11 stripes came back with 10.
- Our checker was wrong too. It missed the navy neckband at first, and on the shirt with 10 stripes it said "All 11 stripes are there".
- Our own ruler moved. On the same person, one test shirt came back about 20% shorter than the other. With the short one as the ruler, clothes that looked fine read up to 26% too long. The checker now blames a garment only for the part its ruler cannot explain.

We fixed what we found on those same pictures, so catching them now proves nothing by itself. [The full record](docs/real-try-ons.md) lists every picture next to what the checker said about it.

## What it cannot see

- It reads tops. Trousers, skirts, dresses and jackets are not supported yet.
- It does not check sleeves, or the shape of a neckline or collar. It does check the color of the neckband.
- It compares trousers and shoes with the original photo, but a change there only leads to a warning.
- On the test shirt, it often misses a change that is only in the width (15 of 23 missed), the print surface (11 of 24) or the color (13 of 26). Missing or moved squares give most fibs away.
- It never says whether a garment fits. It does not measure bodies, recognize faces or label body shapes.
- It cannot check a length on a photo that ends above the hem.
- Results on our photo set may not match results on your customers' photos. Use your own photo set, with permission, before you trust a verdict.

## Use it with Clothsy

Pictures come from one of three modes. Each picture keeps its mode, and the app shows it.

| Mode | Where the picture comes from |
|---|---|
| Simulated | Our own drawing code, with fibs we planted. Never evidence about a real engine |
| Replay | A real Clothsy result, saved unchanged, shown with its date and time |
| Live | A new Clothsy try-on. It costs one credit |

Live calls stay off until you turn them on. Copy `.env.example` to `.env` and set these three values:

```bash
CLOTHSY_API_KEY=your key
LIVE_TRYON_ENABLED=yes
LIVE_CREDIT_BUDGET=100
```

Then see the plan for the first test. This command shows the photos, the garments and the cost. It sends nothing.

```bash
npm run first-live-test
```

To buy the six try-ons, add `--go`. The command shows the plan again and waits for you to type `yes`.

```bash
npm run first-live-test -- --go
```

| Command | What it does | Cost |
|---|---|---|
| `npm run first-live-test` | Three test-shirt designs on two people | 6 credits, after you type `yes` |
| `npm run live-check` | A full check of your products on your people | One credit per picture, after you type `yes` |
| `npm run save-replay` | Saves paid results so the app can replay them without a key | Free |
| `npm run check:audit` | Fails a CI job when a saved check got worse | Free |

On the public site, a judge with a private code can start a small live check in the browser. It uses at most 3 credits, inside a fixed limit per day and in total. [Put the public site on Cloudflare](docs/deploy-cloudflare.md) shows how to turn that on and off.

To check again after an engine update, run `live-check` with `--round 2 --baseline <audit id>`. It buys new pictures and compares them with the earlier check.

To check your own photo, add it with a name and confirm that the person in it is an adult who agreed. The photo stays on your computer in `.data/own-photos`, apart from the copy that goes to Clothsy.

```bash
npm run live-check -- --products halfmoon-logo-tee --photo "me=C:\photos\me.jpg" --photo-consent=yes --purpose demo --name "Me"
```

A credit ledger stands in front of every paid call. It refuses anything over your budget, reuses a result you already paid for, and picks up an interrupted try-on instead of buying it again. [How credits are protected](docs/credits.md) has the details.

## Put the gate in your shop

`TryOnGate` asks the app about one product on one person before it shows a preview. If the answer is missing, slow or "check by hand", it shows your normal photo.

```tsx
<TryOnGate audit="sample-update" product="orchard-check-top" person="m4" describe="Orchard Check Top">
	<ProductPhoto />
</TryOnGate>
```

The same answer is available as JSON from `GET /api/gate`. The [API reference](docs/api.md) lists every route.

## Photos and privacy

- Anyone who has the address of a check can read it. Only the browser that started the check can change a decision or delete it. `live-check` prints a link that gives one browser that right.
- The shop, the products and the people in the sample are made up.
- Photos added with `live-check --photo` lose their location data and stay in the data folder. The app never caches them.
- The **Try one photo** page accepts a photo only after the visitor confirms that they are an adult and agrees. It removes location data, explains what happens to the photo and offers a delete button.

## Work on the code

```bash
npm run typecheck
npm run lint
npm test
npm run build
npm run test:e2e
```

`npm run test:e2e` needs a browser. Install it once with `npx playwright install chromium`.

- [How the app is built](docs/architecture.md)
- [How the demo film is made](video/README.md)
- [API reference](docs/api.md)
- [How credits are protected](docs/credits.md)
- [Decisions](docs/decisions)
- [Put the public site on Cloudflare](docs/deploy-cloudflare.md)

## License

MIT for the code. See [LICENSE](LICENSE).
