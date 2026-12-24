import type { Metadata } from "next";
import Link from "next/link";
import { PRODUCTS } from "@/catalog/products";
import { DRAWN_PEOPLE } from "@/core/people";
import { getApp } from "@/server/app-instance";
import { loadAudit } from "@/ui/audit-data";
import { Drawing } from "@/ui/drawing";
import { NewCheck } from "@/ui/new-check";

export const metadata: Metadata = { title: "Run your own check" };

/** Formatted here in UTC, so the server and the browser show the same day. */
const day = (iso: string): string => new Intl.DateTimeFormat("en-US", { dateStyle: "long", timeZone: "UTC" }).format(new Date(iso));

export default async function NewCheckPage({ searchParams }: { searchParams: Promise<{ after?: string | string[] }> }) {
  const { after } = await searchParams;
  const found = typeof after === "string" ? await loadAudit(after) : null;
  // Only like can be compared with like, and paid pictures are only bought from the command line.
  const old = found?.mode === "simulated" ? found : null;
  const saved = old ? null : await getApp().replay.summary();
  if (found?.mode === "live") return <PaidRecheck id={found.id} productIds={found.productIds} personIds={found.personIds} />;
  return (
    <div className="wrap pt-12">
      <h1 className="text-[clamp(2.2rem,5vw,4rem)]">{old ? "Check again" : "Run your own check"}</h1>
      <p className="mt-4 max-w-[62ch] text-lg">Choose products and people. We dress everyone in the test shirt first, then in your products, and judge every preview.</p>
      <NewCheck
        products={PRODUCTS.map((p) => ({ id: p.id, name: p.name, drawing: <Drawing garment={p.id} /> }))}
        people={DRAWN_PEOPLE.map((p) => p.id)}
        baseline={old ? { id: old.id, name: old.name, productIds: old.productIds, personIds: old.personIds.filter((id) => DRAWN_PEOPLE.some((p) => p.id === id)) } : null}
        saved={saved ? { productIds: saved.productIds, personIds: saved.personIds, repeats: saved.repeats, made: day(saved.from) === day(saved.to) ? `on ${day(saved.from)}` : `between ${day(saved.from)} and ${day(saved.to)}` } : null}
      />
    </div>
  );
}

const PaidRecheck = ({ id, productIds, personIds }: { id: string; productIds: readonly string[]; personIds: readonly string[] }) => (
  <div className="wrap pt-12">
    <h1 className="text-[clamp(2.2rem,5vw,4rem)]">Check again</h1>
    <p className="mt-4 max-w-[62ch] text-lg">This check used paid Clothsy pictures, so new ones are bought from the command line. This command shows the price and sends nothing.</p>
    <pre tabIndex={0} aria-label="Command" className="mt-6 max-w-4xl overflow-x-auto bg-ink p-5 text-[0.92rem] leading-relaxed text-sheet"><code>{`npm run live-check -- --products ${productIds.join(",")} --people ${personIds.join(",")} --name "Recheck" --round 2 --baseline ${id}`}</code></pre>
    <p className="mt-6"><Link href={`/audits/${id}`} className="underline">Back to the check</Link></p>
  </div>
);
