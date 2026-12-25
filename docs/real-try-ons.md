# What 31 real try-ons showed

On December 24, 2026 we sent 31 try-ons to the [Clothsy API](https://clothsyai.fabricvton.com/docs/api). Thirty-one pictures are far too few for a score, so read these as examples. Each try-on took 15 to 26 seconds. The last two show the test shirt that is in the app today. The others show older drawings of it.

## Six test shirts

We put three test-shirt designs on two test photos through the Clothsy API:

- The big-block shirt kept all 28 squares in the right place on both people.
- Some of the small numbers changed. A 2 came back as an 8 and a 16 as a 12.
- The striped shirt came back as a long skirt under the old shirt, both times.
- The trousers and shoes changed in all six pictures, although we only asked for a new top.

Our checker missed the last three at first. It now reads each digit, checks that the shirt sits on the shoulders, and compares the rest of the outfit with the original photo. We tuned it on these six pictures, so catching them now proves nothing by itself.

## Six products, first go

We put three sample products on the same two test photos. The top was not put on in any of the six. The chest still showed the old top, and in four pictures the new one hung below it like a skirt. The checker held back five of the six, but for the wrong reasons, such as a changed color, and it let one through with a warning. It now asks first whether the top was put on at all, and it holds back all six for that reason. We tuned that check on these pictures too.

This was most likely our own doing. Clothsy asks for a product photo, and we had sent flat drawings with long titles.

## Six products, second go

We sent the same three products on the same two photos again, now as pictures that look like shop photos, with short names. This time Clothsy put the new top on in all six. The trousers and shoes stayed the same, all 11 stripes were there and the checks lined up. What slipped was small:

| Product | Person A | Person C |
|---|---|---|
| Harbor Stripe Tee | Safe to show | By hand. The grey neckband came out navy |
| Halfmoon Logo Tee | By hand. The emblem is 17% wider and 12% shorter | Warning. The emblem is 15% wider and 8% shorter |
| Orchard Check Top | Warning. The green is lighter | Warning. The green is lighter |

The green on the test shirt had come out lighter on both people too, before we tried the green top.

We looked at all six pictures by eye before we trusted the checker. It had missed the navy neckband, it said the emblem had moved when it was stretched, and it could not read the outline of a white shirt on a pale wall. We fixed those three, and the verdicts above are the new ones. The limits were set on these same pictures, so they show what the checker does, not how often it is right.

## Seven more, unseen

This was the first fair test: the checker was finished and saved before these pictures existed. We wrote down its verdicts, then looked at every picture ourselves.

Three of them show a real person in a room at home, with their consent. The checker was wrong on all three:

| Picture | What we saw | What the checker said |
|---|---|---|
| Test shirt | It hangs from the waist like a skirt. The numbers 12, 16 and 28 read 13, 18 and 25 | Could not check where it sits. Two squares have a different color, which is not true |
| Halfmoon Logo Tee | Put on well | The top was not put on |
| Harbor Stripe Tee | Put on, but with 10 stripes instead of 11 | The top was not put on |

One mistake caused most of this. In a busy room the checker could not find the shoulders, so it did not notice the skirt and then used it as the ruler for the other two. It now also looks at the chest: when the old top still shows there from side to side, the shirt is not worn as a shirt, and it is never used as a ruler. We also fixed how it files the squares on a turned body, which caused the false color alarm. The three changed numbers still get past it, because they are only about 10 pixels wide in that picture. Without a ruler, the checker could only pass the two tops on to a person.

The other four are new products on the two test photos. The checker called three of them 9 to 12 percent too short and sent one to a person. The colors and prints looked right to us, and we could not judge the length by eye.

## Four more, with a better test shirt

We redrew the test shirt so that it looks like a shop photo and sent it for the same person at home. This time it came back worn as a shirt, with all 28 squares in place. Now the checker had a ruler and could judge the two tops from before. Again we saved its verdicts before we looked.

| Picture | What we saw | What the checker said |
|---|---|---|
| Test shirt | Worn well. The number 6 reads 9 | All squares in place. It missed the 6 |
| Harbor Stripe Tee | 10 stripes instead of 11 | 7 percent too long. "All 11 stripes are there", which is false |
| Halfmoon Logo Tee | Put on well | Warning. It could not check the emblem |
| Orchard Check Top | The checks are bigger and the hem is higher | By hand. 22 percent too short and the print was redrawn |
| Boxy Block Tee, Person A | Put on well | By hand. The print was redrawn, which is not true |
| Everyday Tee, Person C | Darker, with a band where the old hem was | Warning. 13 percent too short |

The false stripe sentence was the worst mistake we found. The checker skipped the count because the length was off, and then named the number anyway. It now counts down to the hem as it was drawn, says "The preview shows 10 stripes. The product has 11.", and never names a number it did not count. On the Boxy Block Tee nothing was redrawn: the line between the two colors sits about 6 percent lower than on the product, and the checker now says that the line moved. We made both fixes on these same pictures, so they are examples and not a score.

## Two more, with the test shirt we use today

We drew the test shirt once more, with rounder numbers, and sent it for Person A and Person C. Both came back worn as a shirt, with all 28 squares in place. The checker read 27 and 26 of the 28 numbers as printed and could not see the rest well enough. On the first shirt, three numbers had changed.

Then we used these two pictures as rulers for the product pictures we already had, and the lengths fell apart. On Person C, the first test shirt said that six tops were 0 to 13 percent too short. The new one said that the same six pictures were 10 to 26 percent too long. Both cannot be right.

The ruler had moved. Clothsy drew the new shirt at the same width and about 20 percent shorter. The print gives that away, because it is then too wide for its length. When we allow for it, the two rulers agree within 4 percent on all 11 pictures where the hem can be read.

The checker now does three things:

- It names only the part of a length change that the ruler cannot explain, such as "at least 12 percent longer".
- When the ruler can explain all of it, it says "We could not check the length" and gives the reason.
- It still looks for the colors, the stripes, the emblem and the trousers where they were drawn.

On Person A the new shirt came out 20 percent too wide for its length. The checker can still judge the color, the print and the rest of the outfit there, but not the length. The "too short" verdicts in the two sections above most likely came from the ruler as well. This rule was made on these pictures, so they are examples and not a score. [Two of them are a test](../tests/product/two-rulers.test.ts) that runs with every change.
