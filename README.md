<img src="assets/icon.svg" width="64" height="64" alt="">

# Liar Liar Attire

**Catch AI try-on fibs before your customers do.**

Liar Liar Attire shows online clothing shops where AI try-on changes a garment, so they know which previews to show, label or hold back.

**[Open the live site](https://liar-liar-attire.signos-app.workers.dev)**. No key, no sign-up. Start with the sample check.

![The home page. A tape measure passes over a test shirt with numbered squares and finds squares 10 and 14 gone and square 21 moved.](docs/images/home.jpg)

Made for HackTheFashion Global'26, Try-On Commerce track. Built on the [Clothsy](https://clothsyai.fabricvton.com/docs/api) try-on API. Clothsy does not run or endorse this project.

> **What is real today.** The app, the checker and the paid-call protection work and are tested. On December 24, 2026 we made 29 Clothsy try-ons. [What they showed](#what-the-first-real-try-ons-showed) is below, and eight of the pictures are in the app. Every other picture and every accuracy number in this repo comes from our own simulators and says so.

## The problem

A try-on preview can look real and still be wrong. A stripe goes missing, a hem moves up, a logo melts. The shopper orders the garment in the picture and gets the one in the box. Today someone at the shop has to spot that by eye, for every product, on every kind of body, again after every engine update.

## How it works

![Six steps. Make a shirt with 28 numbered squares. Dress people in it. Read which squares stayed. Compare your real products on the same people. Decide to show, label or hold back. Check again after an update.](public/pictures/glance.png)

1. **Make a shirt with a known answer.** We draw a test shirt with 28 numbered squares, ruler marks and color patches. We drew it, so we know where everything belongs.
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

Open http://localhost:3000 and select **Open the sample check**.

A one-minute tour:

1. Drag the tape across the shirt on the home page. Three squares are wrong.
2. Open the sample check. It holds 30 previews, 19 safe, 2 with a warning and 9 held back, compared with an earlier check.
3. Open the Orchard Check Top on Mannequin 4. The page shows both pictures, the changed areas, the reason and what to do next.
4. Open the sample shop and look at the same top. The shop shows the product photo instead of the redrawn preview.

Then open **Real check** in the menu. It holds eight pictures Clothsy made for us, unchanged, with our verdict on six previews and the time each one took.

To watch a check run from start to finish, open **Run your own check**. It uses a pretend engine and costs nothing.

![A check of six products on five people. It lists what got worse and better since the last check, with the pictures from before and now.](docs/images/check.jpg)

## How often the checker is wrong

A second AI coding agent wrote two picture generators, A and B, without seeing how the checker works. We ran the checker on each one blind and kept the first results, good or bad. Then we fixed what they showed. After each later change to the checker we ran it once on scenes nobody had drawn before, and the table shows the latest of those runs.

| Simulated pictures | Fibs caught | Fibs missed | Honest pictures called a fib |
|---|---|---|---|
| Test shirt, first run, generator A | 125 of 160 (78%) | 11 of 160 (7%) | 16 of 40 (40%) |
| Test shirt, first run, generator B | 163 of 193 (84%) | 18 of 193 (9%) | 15 of 40 (38%) |
| Test shirt, today, generator B | 174 of 195 (89%) | 18 of 195 (9%) | 2 of 40 (5%) |
| Products, first run, generator B | 175 of 199 (88%) | 5 of 199 (3%) | 32 of 40 (80%) |
| Products, today, generator B | 194 of 198 (98%) | 0 of 198 (0%) | 3 of 40 (8%) |

The rest went to a person. Scores move with the scenes. On the two sets before this one, the same code catches 177 and 168 of 196 shirt fibs, and 193 of 200 and 182 of 197 product fibs, so small steps up or down come from the scenes and not from the checker. Missing none of 198 does not mean it never misses: on those two sets it let three product fibs through. By the last run we had studied generator B, so the last run tests new pictures, not a new kind of picture. These numbers describe our checker on simulated pictures. Real pictures may be harder. The **How we measure** page lists every check, its limit and its range of error.

Repeat the last run with these commands:

```bash
npx tsx eval/blind.ts shirts 7008 40
npx tsx eval/blind.ts products 7008 40
```

## What the first real try-ons showed

Twenty-nine pictures are far too few for a score, so read these as examples. Each try-on took 15 to 26 seconds.

**Six test shirts.** We put three test-shirt designs on two test photos through the Clothsy API:

- The big-block shirt kept all 28 squares in the right place on both people.
- Some of the small numbers changed. A 2 came back as an 8 and a 16 as a 12.
- The striped shirt came back as a long skirt under the old shirt, both times.
- The trousers and shoes changed in all six pictures, although we only asked for a new top.

Our checker missed the last three at first. It now reads each digit, checks that the shirt sits on the shoulders, and compares the rest of the outfit with the original photo. We tuned it on these six pictures, so catching them now proves nothing by itself.

**Six products, first go.** Then we put three sample products on the same two test photos. The top was not put on in any of the six. The chest still showed the old top, and in four pictures the new one hung below it like a skirt. The checker held back five of the six, but for the wrong reasons, such as a changed color, and it let one through with a warning. It now asks first whether the top was put on at all, and it holds back all six for that reason. We tuned that check on these pictures too.

This was most likely our own doing. Clothsy asks for a product photo, and we had sent flat drawings with long titles.

**Six products, second go.** We sent the same three products on the same two photos again, now as pictures that look like shop photos, with short names. This time Clothsy put the new top on in all six. The trousers and shoes stayed the same, all 11 stripes were there and the checks lined up. What slipped was small:

| Product | Person A | Person C |
|---|---|---|
| Harbor Stripe Tee | Safe to show | By hand. The grey neckband came out navy |
| Halfmoon Logo Tee | By hand. The emblem is 18% wider and 12% shorter | By hand. The emblem is 16% wider and 8% shorter |
| Orchard Check Top | Warning. The green is lighter | Warning. The green is lighter |

The green on the test shirt had come out lighter on both people too, before we tried the green top.

We looked at all six pictures by eye before we trusted the checker. It had missed the navy neckband, it said the emblem had moved when it was stretched, and it could not read the outline of a white shirt on a pale wall. We fixed those three, and the verdicts above are the new ones. The limits were set on these same pictures, so they show what the checker does, not how often it is right.

**Seven more, unseen.** This was the first fair test: the checker was finished and saved before these pictures existed. We wrote down its verdicts, then looked at every picture ourselves.

Three of them show a real person in a room at home, with their consent. The checker was wrong on all three:

| Picture | What we saw | What the checker said |
|---|---|---|
| Test shirt | It hangs from the waist like a skirt. The numbers 12, 16 and 28 read 13, 18 and 25 | Could not check where it sits. Two squares have a different color, which is not true |
| Halfmoon Logo Tee | Put on well | The top was not put on |
| Harbor Stripe Tee | Put on, but with 10 stripes instead of 11 | The top was not put on |

One mistake caused most of this. In a busy room the checker could not find the shoulders, so it did not notice the skirt and then used it as the ruler for the other two. It now also looks at the chest: when the old top still shows there from side to side, the shirt is not worn as a shirt, and it is never used as a ruler. We also fixed how it files the squares on a turned body, which caused the false color alarm. The three changed numbers still get past it, because they are only about 10 pixels wide in that picture. Without a ruler, the checker could only pass the two tops on to a person.

The other four are new products on the two test photos. The checker called three of them 9 to 12 percent too short and sent one to a person. The colors and prints looked right to us, and we could not judge the length by eye.

**Four more, with a better test shirt.** We redrew the test shirt so that it looks like a shop photo and sent it for the same person at home. This time it came back worn as a shirt, with all 28 squares in place. Now the checker had a ruler and could judge the two tops from before. Again we saved its verdicts before we looked.

| Picture | What we saw | What the checker said |
|---|---|---|
| Test shirt | Worn well. The number 6 reads 9 | All squares in place. It missed the 6 |
| Harbor Stripe Tee | 10 stripes instead of 11 | 7 percent too long. "All 11 stripes are there", which is false |
| Halfmoon Logo Tee | Put on well | Warning. It could not check the emblem |
| Orchard Check Top | The checks are bigger and the hem is higher | By hand. 22 percent too short and the print was redrawn |
| Boxy Block Tee, Person A | Put on well | By hand. The print was redrawn, which is not true |
| Everyday Tee, Person C | Darker, with a band where the old hem was | Warning. 13 percent too short |

The false stripe sentence was the worst mistake we found. The checker skipped the count because the length was off, and then named the number anyway. It now counts down to the hem as it was drawn, says "The preview shows 10 stripes. The product has 11.", and never names a number it did not count. On the Boxy Block Tee nothing was redrawn: the line between the two colors sits about 6 percent lower than on the product, and the checker now says that the line moved. We made both fixes on these same pictures, so they are examples and not a score.

## What it cannot see

- It reads tops. Trousers, skirts, dresses and jackets are not supported yet.
- It does not check sleeves, or the shape of a neckline or collar. It does check the color of the neckband.
- It compares trousers and shoes with the original photo, but a change there only leads to a warning.
- On the test shirt, it often misses a change that is only in the width (16 of 23 missed), the print surface (9 of 23) or the color (12 of 26). Missing or moved squares give most fibs away.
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

To buy the six try-ons, add two flags. The command shows the plan again and waits for you to type `yes`.

```bash
npm run first-live-test -- --organizers-approved=yes --go
```

| Command | What it does | Cost |
|---|---|---|
| `npm run first-live-test` | Three test-shirt designs on two people | 6 credits, after you type `yes` |
| `npm run live-check` | A full check of your products on your people | One credit per picture, after you type `yes` |
| `npm run save-replay` | Saves paid results so the app can replay them without a key | Free |
| `npm run check:audit` | Fails a CI job when a saved check got worse | Free |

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
- The sample uses five drawn mannequins.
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
- [API reference](docs/api.md)
- [How credits are protected](docs/credits.md)
- [Decisions](docs/decisions)
- [Put the public site on Cloudflare](docs/deploy-cloudflare.md)

## License

MIT for the code. See [LICENSE](LICENSE).
