import type { Metadata } from "next";
import Link from "next/link";
import { OLD_TOP_SHARE, PLACE_TOLERANCE } from "@/core/detector/place";
import { THRESHOLDS as T, THRESHOLDS_VERSION } from "@/core/detector/thresholds";
import type { CheckId } from "@/core/domain";
import { OUTFIT_TOLERANCE } from "@/core/product/outfit";
import { OLD_TOP_TOLERANCE } from "@/core/product/worn";
import { PRODUCT_LIMITS as P } from "@/core/product/read-product";
import { CHECK_NAME, VerdictTag } from "@/ui/bits";
import { percent, RUNS, type Run } from "@/ui/results";
import { SplitBar, SplitKey } from "@/ui/split-bar";

export const metadata: Metadata = { title: "How we measure", description: "What we check, the limits we use, how often our checker is wrong, and what it cannot see." };

const pct = (v: number): string => `${Math.round(v * 100)}%`;
const SHIRT: readonly { check: CheckId; looks: string; limit: string; why: string }[] = [
  { check: "marks", looks: "Is every square there, in its own color?", limit: "One missing or repainted square", why: "Squares hidden by an arm or a fold do not count as missing." },
  { check: "order", looks: "Is every square in its own place?", limit: "One square out of place", why: "No two rows of colors match, so a swap shows." },
  { check: "hem", looks: "Does the shirt end where it should?", limit: `${T.hemRows} rows of squares`, why: "With no arm in the way, honest pictures stayed under 0.2 rows, loose bellies and low cameras included." },
  { check: "width", looks: "Is the print as wide as it is long?", limit: `${T.widthPercent}% too narrow, ${T.widthPercentStretched}% too wide`, why: "A broad body stretches an honest shirt. A tighter limit would call bigger customers a fib." },
  { check: "print", looks: "Do the squares sit on one smooth surface?", limit: `${pct(T.printStray)} of the gap between squares`, why: "Folds move squares a little. A redrawn print moves them more." },
  { check: "color", looks: "Are the dyes right once we remove the light?", limit: `Color distance ${T.colorDistance}`, why: "The white fabric beside each square tells us the light." },
  { check: "numbers", looks: "Do the small numbers still say what we printed?", limit: `One clear new number, or more than ${pct(T.numberShare)} garbled`, why: "Small text is the first detail an engine loses. A fold may swallow a few numbers, but it never turns a 2 into an 8." },
  { check: "place", looks: "Is it worn as a shirt?", limit: `${PLACE_TOLERANCE}% of its length too low, or the old top still on ${pct(OLD_TOP_SHARE)} of the chest`, why: "A perfect print can still be drawn as a skirt." },
];
const PRODUCT: readonly { check: CheckId; looks: string; limit: string }[] = [
  { check: "place", looks: "Was the top put on at all? An engine can leave the old one on, or hang the new one from the waist", limit: `Old top on ${OLD_TOP_TOLERANCE}% of the chest. The other checks only run after this one` },
  { check: "color", looks: "The fabric and the neckband against your product drawing, with this person's light removed", limit: `Color distance ${P.color}, or ${P.neckband} for the neckband` },
  { check: "print", looks: "Stripes, checks and repeats, tile by tile, with the garment laid flat again", limit: `${pct(P.tilesAgree)} of tiles must match` },
  { check: "logo", looks: "The emblem: is it there, in its place, and not stretched or squeezed?", limit: `Match of ${P.logoFit} on a scale of -1 to 1, or ${pct(P.logoAspect - 1)} out of proportion` },
  { check: "length", looks: "Where the hem falls, using the test shirt as the ruler", limit: `${P.length}% of its length` },
  { check: "silhouette", looks: "How wide the garment is, against the test shirt on the same person", limit: `${P.width}% too narrow, or up to ${P.widthLoose}% too wide, because loose fabric hangs` },
  { check: "outfit", looks: "Trousers, shoes and everything else below the garment, against the original photo", limit: `${OUTFIT_TOLERANCE}% of that area. Never more than a warning, because the garment itself may be right` },
];
const NOT_CHECKED = [
  "Sleeves, and the shape of the neckline or collar",
  "Whether it would really fit. We never measure a body",
  "A garment made a little wider, because broad bodies do that to honest shirts",
  "A length on a photo that ends above the hem",
  "Whether results on your customers' photos match ours. Try your own photo set, with permission",
  "The edge of fabric in front of a wall of the same shade, when the shadows are too soft to show it",
  "Trousers, skirts, dresses and jackets. This version reads tops",
];

const TITLE: Record<Run["summary"]["kind"], string> = { shirts: "Test shirt", products: "Products" };

function RunRow({ run }: { run: Run }) {
  const { fibs, honest, pictures, scenes, kind } = run.summary;
  return (
    <li className="border-t border-line py-7">
      <div className="grid gap-x-10 gap-y-5 lg:grid-cols-[17rem_1fr_1fr]">
        <div>
          <h4 className="text-xl font-semibold">{TITLE[kind]}</h4>
          <p className="mt-1 text-[0.95rem] text-soft">{run.note} {pictures} pictures, {scenes} scenes.</p>
        </div>
        <div>
          <p className="mb-1.5">{fibs.caught.of} pictures with a fib</p>
          <SplitBar label="Pictures with a fib" parts={[{ name: "Caught", rate: fibs.caught, tone: "right" }, { name: "Sent to a person", rate: fibs.byHand, tone: "ask" }, { name: "Missed", rate: fibs.wronglyPassed, tone: "wrong" }]} />
          <p className="mt-1.5 text-[0.95rem] text-soft">{percent(fibs.wronglyPassed)} got past us ({fibs.wronglyPassed.hits} of {fibs.wronglyPassed.of})</p>
        </div>
        <div>
          <p className="mb-1.5">{honest.passed.of} honest pictures</p>
          <SplitBar label="Honest pictures" parts={[{ name: "Passed", rate: honest.passed, tone: "right" }, { name: "Sent to a person", rate: honest.byHand, tone: "ask" }, { name: "False alarm", rate: honest.falseAlarm, tone: "wrong" }]} />
          <p className="mt-1.5 text-[0.95rem] text-soft">{percent(honest.falseAlarm)} false alarms ({honest.falseAlarm.hits} of {honest.falseAlarm.of})</p>
        </div>
      </div>
      <details className="mt-4">
        <summary className="inline-flex min-h-11 items-center underline underline-offset-4">Every check, with ranges</summary>
        <div className="mt-2 overflow-x-auto" tabIndex={0} role="region" aria-label={`Results per check, ${TITLE[kind]}`}>
          <table className="w-full min-w-[40rem] text-left tabular-nums">
            <thead><tr className="border-b-2 border-ink">{["Check", "Caught", "Missed", "False alarm", "Could not check"].map((h) => <th key={h} scope="col" className="py-2 pr-4 font-semibold">{h}</th>)}</tr></thead>
            <tbody>
              {run.summary.checks.map((c) => (
                <tr key={c.check} className="border-b border-line">
                  <th scope="row" className="py-2 pr-4 font-normal">{CHECK_NAME[c.check as CheckId] ?? c.check}</th>
                  {[c.caught, c.missed, c.falseAlarm, c.couldNotCheck].map((r, i) => <td key={i} className="py-2 pr-4">{r.of ? <>{percent(r)} <span className="text-sm text-soft">{r.hits} of {r.of}</span></> : <span className="text-soft">None in the set</span>}</td>)}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <p className="mt-3 max-w-[70ch] text-[0.95rem] text-soft">Scenes were drawn again 2,000 times to see how much luck is in here. Fibs caught: between {pct(fibs.caught.low)} and {pct(fibs.caught.high)}. False alarms: between {pct(honest.falseAlarm.low)} and {pct(honest.falseAlarm.high)}. Half the pictures were read in under {(run.summary.medianMs / 1000).toFixed(1)} seconds. Code version {run.commit}, limits {run.summary.thresholds}, seed {run.summary.seed}.</p>
      </details>
    </li>
  );
}

export default function MethodPage() {
  const first = RUNS.filter((r) => r.stage === "first");
  const now = RUNS.filter((r) => r.stage === "now");
  return (
    <>
      <div className="wrap pt-12">
        <h1 className="max-w-[16ch] text-[clamp(2.4rem,6vw,5rem)]">How we measure, and how often we are wrong</h1>
        <p className="mt-5 max-w-[62ch] text-lg">A checker that hides its own mistakes would be a poor lie detector. So here are the limits we use, the tests we failed, and the things we cannot see.</p>
      </div>

      <section className="mt-16 bg-sheet py-16" aria-labelledby="results">
        <div className="wrap">
          <h2 id="results" className="max-w-[22ch] text-[clamp(1.9rem,3.6vw,3rem)]">We had a second AI try to fool it</h2>
          <p className="mt-4 max-w-[66ch]">A separate coding agent wrote two picture generators without seeing how our checker works. Then we ran the checker on their pictures. <strong>Every picture in this test is simulated. These numbers describe our checker, not Clothsy</strong> or any other engine. Real pictures may be harder. The eighteen real ones we bought were: each batch showed us something we had missed, such as a changed digit or a neckband in the wrong color, and we added a check for it. <Link href="/audits/clothsy-real" className="underline">See the last six</Link>.</p>
          <div className="mt-6"><SplitKey names={[["right", "Got it right"], ["ask", "Asked a person"], ["wrong", "Got it wrong"]]} /></div>
          {now.length > 0 ? (
            <>
              <h3 className="mt-10 text-2xl">Today</h3>
              <p className="mb-4 mt-1 max-w-[66ch] text-soft">New pictures nobody had looked at before the run. By now we had studied how that generator works, so this is a fair test but no longer a surprise.</p>
              <ul>{now.map((r) => <RunRow key={r.name} run={r} />)}</ul>
            </>
          ) : null}
          <h3 className="mt-12 text-2xl">The first tries, kept as they were</h3>
          <p className="mb-4 mt-1 max-w-[66ch] text-soft">Each generator only gets to surprise us once. On products our first version called 32 of 40 honest pictures a fib. We kept that result here and fixed the checker.</p>
          <ul>{first.map((r) => <RunRow key={r.name} run={r} />)}</ul>
        </div>
      </section>

      <section className="wrap pt-20" aria-labelledby="shirt">
        <h2 id="shirt" className="text-[clamp(1.9rem,3.6vw,3rem)]">What we read off the test shirt</h2>
        <div className="mt-6 overflow-x-auto" tabIndex={0} role="region" aria-label="Checks on the test shirt">
          <table className="w-full min-w-[46rem] text-left">
            <thead><tr className="border-b-2 border-ink">{["Check", "The question", "It counts as changed past", "Why there"].map((h) => <th key={h} scope="col" className="py-2 pr-6 font-semibold">{h}</th>)}</tr></thead>
            <tbody>{SHIRT.map((r) => <tr key={r.check} className="border-b border-line align-top"><th scope="row" className="py-3 pr-6 font-semibold">{CHECK_NAME[r.check]}</th><td className="py-3 pr-6">{r.looks}</td><td className="py-3 pr-6">{r.limit}</td><td className="py-3 text-soft">{r.why}</td></tr>)}</tbody>
          </table>
        </div>
        <h2 className="mt-16 text-[clamp(1.9rem,3.6vw,3rem)]">What we read off your products</h2>
        <p className="mt-3 max-w-[66ch]">The test shirt on the same person tells us their light and their size in the picture. Then the product is laid flat again and compared with your own drawing of it. Shirt evidence and product evidence stay apart. The shirt can speak for a gap, but it never clears or fails a product by itself.</p>
        <div className="mt-6 overflow-x-auto" tabIndex={0} role="region" aria-label="Checks on products">
          <table className="w-full min-w-[40rem] text-left">
            <thead><tr className="border-b-2 border-ink">{["Check", "What we compare", "Limit"].map((h) => <th key={h} scope="col" className="py-2 pr-6 font-semibold">{h}</th>)}</tr></thead>
            <tbody>{PRODUCT.map((r) => <tr key={r.check} className="border-b border-line align-top"><th scope="row" className="py-3 pr-6 font-semibold">{CHECK_NAME[r.check]}</th><td className="py-3 pr-6">{r.looks}</td><td className="py-3">{r.limit}</td></tr>)}</tbody>
          </table>
        </div>
        <p className="mt-4 text-[0.95rem] text-soft">Limits version {THRESHOLDS_VERSION}. A saved check keeps the version it was judged with.</p>
      </section>

      <section className="wrap grid gap-14 pt-20 lg:grid-cols-2" aria-label="Verdicts and blind spots">
        <div>
          <h2 className="text-[clamp(1.9rem,3.6vw,3rem)]">How a verdict is made</h2>
          <dl className="mt-6 grid gap-6">
            <div><dt><VerdictTag verdict="safe" /></dt><dd className="mt-2">Every check on the product matched.</dd></div>
            <div><dt><VerdictTag verdict="warn" /></dt><dd className="mt-2">Something small changed, or a check could not be done but the test shirt kept that same detail on the same person. The shopper sees a plain caption.</dd></div>
            <div><dt><VerdictTag verdict="check" /></dt><dd className="mt-2">Something big changed, a try is missing, or a check could not be done and nothing else speaks for it. The shopper sees your product photo until a person decides.</dd></div>
          </dl>
          <p className="mt-6">&ldquo;Could not check&rdquo; never counts as a pass.</p>
        </div>
        <div>
          <h2 className="text-[clamp(1.9rem,3.6vw,3rem)]">What we do not check</h2>
          <ul className="mt-6 grid gap-3">{NOT_CHECKED.map((t) => <li key={t} className="border-l-4 border-ink pl-4">{t}</li>)}</ul>
        </div>
      </section>

      <p className="wrap pt-16"><Link href="/audits/sample-update" className="btn">Open the sample check</Link></p>
    </>
  );
}
