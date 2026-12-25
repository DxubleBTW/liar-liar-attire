import { matrix, verdictCounts } from "@/core/audit";
import { SAMPLE_UPDATE as audit } from "@/sample";
import { CHAPTERS, type Chapter, type ChapterId, type Question, type Tab } from "@/ui/film/chapters";
import { Film } from "@/ui/film/film";
import { inHundred } from "@/ui/film/words";
import { FIBBED, fibbedUrl } from "@/ui/clothes";
import { percent, RUNS, type Rate, type Run } from "@/ui/results";

const run = (kind: Run["summary"]["kind"]): Run["summary"] => RUNS.find((r) => r.stage === "now" && r.summary.kind === kind)!.summary;
const shirts = run("shirts");
const products = run("products");
const fibShares = (s: Run["summary"]): [number, number, number] => inHundred([s.fibs.caught.hits, s.fibs.byHand.hits, s.fibs.wronglyPassed.hits]) as [number, number, number];
const both = (pick: (s: Run["summary"]) => Rate): number => pick(shirts).hits + pick(products).hits;
const honest = both((s) => ({ ...s.honest.passed, hits: s.honest.passed.of }));
const BLIND = [fibShares(shirts), fibShares(products), inHundred([both((s) => s.honest.passed), both((s) => s.honest.byHand), both((s) => s.honest.falseAlarm)]) as [number, number, number]] as const;

const counts = verdictCounts(matrix(audit));
const ALL = counts.safe + counts.warn + counts.check;
const VERDICTS = [counts.safe, counts.warn, counts.check] as const;
const missed = ([, , n]: readonly [number, number, number]): string => (n ? `${n} got past us` : "none got past us");

/** These scenes show measured numbers, so their words are made here. */
const TABS: Partial<Record<ChapterId, readonly Tab[]>> = {
  verdicts: [
    { id: "safe", name: "Show", big: `${counts.safe}`, unit: `of ${ALL}`, says: "Safe to show. We found no change that matters." },
    { id: "warn", name: "Warn", big: `${counts.warn}`, unit: `of ${ALL}`, says: "Show with a warning. Something small changed, so the preview gets a note." },
    { id: "check", name: "Check", big: `${counts.check}`, unit: `of ${ALL}`, says: "Check by hand. Something is wrong or hard to read, so the shop keeps its normal photo." },
  ],
  blind: [
    { id: "shirts", name: "Test shirt", big: `${BLIND[0][0]}`, unit: "in 100 caught", says: `${shirts.fibs.caught.of} hidden fibs. For every 100, ${BLIND[0][1]} went to a person and ${missed(BLIND[0])}.` },
    { id: "products", name: "Clothes", big: `${BLIND[1][0]}`, unit: "in 100 caught", says: `${products.fibs.caught.of} hidden fibs. For every 100, ${BLIND[1][1]} went to a person and ${missed(BLIND[1])}.` },
    { id: "honest", name: "No fib", big: `${BLIND[2][0]}`, unit: "in 100 passed", says: `${honest} honest pictures. For every 100, ${BLIND[2][1]} went to a person and ${BLIND[2][2]} raised a false alarm.` },
  ],
};
const QUESTIONS: readonly Question[] = [
  { id: "print", ask: "Do I have to print the shirt?", says: "No. It is a picture. We send it to the try-on tool in place of your product photo and read what comes back." },
  { id: "shopper", ask: "What does a shopper see?", says: "A preview that passed, or your normal product photo. Never a fib we caught." },
  { id: "unsure", ask: "What if you can’t tell?", says: "Then a person looks at it. If we couldn’t check something, it never counts as a pass." },
  { id: "misses", ask: "How often are you wrong?", says: `In our blind test, ${percent(shirts.fibs.wronglyPassed)} of the test-shirt fibs got past us, and ${products.fibs.wronglyPassed.hits} of ${products.fibs.wronglyPassed.of} on clothes.`, link: { href: "/method", name: "How we measure" } },
  { id: "tools", ask: "Which try-on tools can I check?", says: "Clothsy works today. The check only looks at pictures, so other tools can be added." },
];
const SCENES = CHAPTERS.map((c): Chapter & { id: ChapterId } => ({ ...c, ...(TABS[c.id] && { tabs: TABS[c.id]! }), ...(c.id === "asks" && { questions: QUESTIONS }) }));
const GARMENTS = FIBBED.map(({ id, spot }) => ({ shop: fibbedUrl(id, false), ai: fibbedUrl(id, true), spot }));

export default function Home() {
  return (
    <div className="night">
      <Film chapters={SCENES} verdicts={VERDICTS} blind={BLIND} shirt="/home/blank-tee.webp" garments={GARMENTS} />
    </div>
  );
}
