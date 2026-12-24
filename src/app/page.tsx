import Image from "next/image";
import Link from "next/link";
import { preload } from "react-dom";
import { getProduct } from "@/catalog/products";
import { cell, compare, leadRun, matrix, shirtRun, speed, verdictCounts } from "@/core/audit";
import { isDone } from "@/core/domain";
import { personName } from "@/core/people";
import { REAL_CHECK, SAMPLE_FIRST, SAMPLE_UPDATE as audit } from "@/sample";
import { pictureUrl } from "@/sample/urls";
import { VerdictTag } from "@/ui/bits";
import { Drawing } from "@/ui/drawing";
import { ScanStage } from "@/ui/scan-stage";

const HERO_PERSON = "m4";
const DOOR = [
  { product: "halfmoon-logo-tee", person: "m1", title: "It matches, so shoppers see it" },
  { product: "everyday-ochre-tee", person: "m2", title: "A little off, so it gets a caption" },
  { product: "orchard-check-top", person: "m4", title: "The print was redrawn, so the real photo stays" },
] as const;

const plural = (n: number, word: string): string => `${n} ${word}${n === 1 ? "" : "s"}`;

export default function Home() {
  const hero = shirtRun(audit, HERO_PERSON)!;
  const heroImage = pictureUrl(audit.id, hero.state.image);
  preload(heroImage, { as: "image", fetchPriority: "high" });
  const counts = verdictCounts(matrix(audit));
  const drifts = compare(SAMPLE_FIRST, audit);
  const better = drifts.filter((d) => d.drift === "better").length;
  const worse = drifts.filter((d) => d.drift === "worse").length;
  const real = matrix(REAL_CHECK);
  const wait = speed(REAL_CHECK)!;
  const worn = real.filter((c) => leadRun(REAL_CHECK, c)?.state.reading.findings.some((f) => f.check === "place" && f.outcome === "ok")).length;

  return (
    <>
      <section className="grid lg:min-h-[min(calc(100svh-4.2rem),54rem)] lg:grid-cols-[minmax(0,1fr)_minmax(0,1.12fr)]">
        <div className="flex flex-col justify-center gap-6 px-5 py-10 md:px-10 lg:py-12 lg:pl-[max(2.5rem,calc((100vw-80rem)/2))] lg:pr-14">
          <h1 className="text-[clamp(2.6rem,5.4vw,4.9rem)] max-sm:min-h-[4lh]">Catch AI <span className="whitespace-nowrap">try-on</span> fibs before your customers&nbsp;do.</h1>
          <p className="max-w-[46ch] text-xl leading-normal">
            Liar Liar Attire shows online clothing shops where AI try-on changes a garment, so they know which previews to show, label or hold back.
          </p>
          <div className="flex flex-wrap gap-3">
            <Link href={`/audits/${audit.id}`} className="btn">Open the sample check</Link>
            <Link href="/shop" className="btn btn-plain">See it in a shop</Link>
          </div>
          <p className="max-w-[52ch] text-[0.95rem] text-soft">No account and no key needed. We planted the fibs in this sample ourselves, so they say nothing about Clothsy or any other engine.</p>
        </div>
        <div className="h-[34rem] sm:h-[42rem] lg:h-auto">
          <ScanStage image={heroImage} more={`/audits/${audit.id}/shirt/${HERO_PERSON}`} marks={hero.state.reading.marks.map(({ id, number, state, quad, note }) => ({ id, number, state, quad, note }))} />
        </div>
      </section>

      <section className="wrap pt-24" aria-labelledby="how">
        <h2 id="how" className="max-w-[18ch] text-[clamp(2rem,4vw,3.4rem)]">We know every answer on this shirt. So fibs stand out.</h2>
        <ol className="mt-12 grid gap-x-10 gap-y-14 lg:grid-cols-[0.8fr_1.6fr_1fr]">
          <li>
            <div className="aspect-[13/14] bg-sheet p-5"><Drawing garment="blocks" title="The numbered test shirt, laid flat" /></div>
            <p className="mt-4 text-xl font-semibold">1. Make a shirt with nothing to hide</p>
            <p className="mt-1 text-soft">Twenty-eight numbered squares in six colors, plus ruler marks. We printed it, so we know every answer.</p>
          </li>
          <li>
            <div className="grid grid-cols-5">
              {audit.personIds.map((p) => (
                <Image key={p} src={pictureUrl(audit.id, shirtRun(audit, p)!.state.image)} alt={`Simulated try-on of the test shirt on ${personName(p)}`} width={384} height={576} sizes="(min-width: 1024px) 10vw, 20vw" className="aspect-[4/9] w-full object-cover lg:aspect-[4/11.1]" />
              ))}
            </div>
            <p className="mt-4 text-xl font-semibold">2. Put it on different people</p>
            <p className="mt-1 text-soft">The try-on engine dresses each one. We read back which squares stayed, moved, changed or disappeared. Then we check your real products on the same people.</p>
          </li>
          <li>
            <div className="flex aspect-[13/14] flex-col justify-center gap-5 bg-sheet p-6 text-[1.15rem]">
              <VerdictTag verdict="safe" className="self-start" />
              <VerdictTag verdict="warn" className="self-start" />
              <VerdictTag verdict="check" className="self-start" />
            </div>
            <p className="mt-4 text-xl font-semibold">3. Decide with evidence</p>
            <p className="mt-1 text-soft">Three verdicts, each with a reason and a next step. If we could not check something, we say so. It never counts as a pass.</p>
          </li>
        </ol>
      </section>

      <section className="wrap grid gap-x-16 gap-y-10 pt-28 lg:grid-cols-[1fr_1.35fr]" aria-labelledby="real">
        <div>
          <h2 id="real" className="max-w-[14ch] text-[clamp(2rem,4vw,3.4rem)]">Then we tried it on real Clothsy pictures</h2>
          <p className="mt-5 max-w-[46ch] text-lg">Clothsy put the new top on the person in {worn} of {real.length} previews. The small things are what slipped, and those are easy to miss by eye.</p>
          <dl className="mt-7 flex flex-wrap gap-x-10 gap-y-3 tabular-nums">
            {[["Usual wait", wait.median], ["Slowest", wait.slowest]].map(([k, ms]) => (
              <div key={k}><dt className="text-[0.95rem] text-soft">{k}</dt><dd className="font-display text-3xl font-extrabold">{(Number(ms) / 1000).toFixed(1)} s</dd></div>
            ))}
          </dl>
          <Link href={`/audits/${REAL_CHECK.id}`} className="btn mt-8">Open the real check</Link>
        </div>
        <div>
          <ul>
            {real.map((c) => (
              <li key={c.key} className="border-t border-line first:border-t-2 first:border-ink">
                <Link href={`/audits/${REAL_CHECK.id}/${c.productId}/${c.personId}`} className="group grid grid-cols-[4rem_1fr] items-center gap-x-5 gap-y-2 py-4 no-underline sm:grid-cols-[4rem_1fr_auto]">
                  <span className="block size-16"><Drawing garment={c.productId} /></span>
                  <span><span className="block font-semibold">{getProduct(c.productId).name} on <span className="whitespace-nowrap">{personName(c.personId)}</span></span><span className="block group-hover:underline">{c.decision?.reason}</span></span>
                  <VerdictTag verdict={c.final} className="max-sm:col-start-2 max-sm:justify-self-start" />
                </Link>
              </li>
            ))}
          </ul>
          <p className="border-t border-line pt-4 text-[0.95rem] text-soft">Six pictures are examples, not a score. We set some limits after looking at them.</p>
        </div>
      </section>

      <section className="mt-28 bg-sheet py-20" aria-labelledby="door">
        <div className="wrap">
          <h2 id="door" className="max-w-[20ch] text-[clamp(2rem,4vw,3.4rem)]">Good previews go out. Shaky ones wait at the door.</h2>
          <p className="mt-5 max-w-[60ch] text-lg">A small gate sits between the try-on and your product page. It asks us before every preview, and when in doubt it shows your normal photo.</p>
          <ul className="mt-12 grid gap-x-8 gap-y-12 md:grid-cols-3">
            {DOOR.map(({ product, person, title }) => {
              const c = cell(audit, product, person);
              const run = c.runs.find(isDone)!;
              const held = c.final === "check";
              return (
                <li key={product}>
                  <div className="relative aspect-[4/5] overflow-hidden bg-paper">
                    {held ? <div className="p-8"><Drawing garment={product} title={`${getProduct(product).name}, normal product photo`} /></div> : (
                      <Image src={pictureUrl(audit.id, run.state.image)} alt={`Simulated try-on of the ${getProduct(product).name} on ${personName(person)}`} fill sizes="(min-width: 768px) 30vw, 90vw" className="object-cover object-[50%_35%]" />
                    )}
                    <span className="stamp absolute left-3 top-3">{held ? "Product photo" : "Simulated try-on"}</span>
                    {c.decision?.shopperCaption && !held ? <p className="absolute inset-x-3 bottom-3 bg-warn-wash px-3 py-2 text-[0.95rem] text-warn-ink">{c.decision.shopperCaption}</p> : null}
                  </div>
                  <VerdictTag verdict={c.final} className="mt-4" />
                  <p className="mt-3 text-xl font-semibold">{title}</p>
                  <p className="mt-1 text-soft">{c.decision?.reason}</p>
                </li>
              );
            })}
          </ul>
          <Link href="/shop" className="btn mt-12">Walk through the sample shop</Link>
        </div>
      </section>

      <section className="wrap grid gap-10 pt-24 lg:grid-cols-[1.1fr_1fr] lg:items-end" aria-labelledby="again">
        <div>
          <h2 id="again" className="max-w-[16ch] text-[clamp(2rem,4vw,3.4rem)]">A smoke alarm for AI try-on</h2>
          <p className="mt-5 max-w-[56ch] text-lg">Engines get updated and nobody rings your shop. Run the same check again after a new version, a new product or a new photo, and see what got better and what got worse.</p>
        </div>
        <div className="border-l-4 border-ink pl-6">
          <p className="text-lg">In the sample, a pretend update made {plural(better, "preview")} better and {worse} worse. Of {counts.safe + counts.warn + counts.check} previews, {counts.safe} are safe, {counts.warn} need a caption and {counts.check} need a look.</p>
          <Link href={`/audits/${audit.id}`} className="btn btn-plain mt-5">See what the update broke</Link>
        </div>
      </section>
    </>
  );
}
