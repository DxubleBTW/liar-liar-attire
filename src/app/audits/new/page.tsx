import type { Metadata } from "next";
import Link from "next/link";
import { PRODUCTS } from "@/catalog/products";
import { SAMPLE_PEOPLE, SENT_PEOPLE } from "@/core/people";
import { recheckCommand } from "@/core/recheck";
import { getApp } from "@/server/app-instance";
import { isJudgeCheck } from "@/shared/api";
import { loadAudit } from "@/ui/audit-data";
import { NewCheck } from "@/ui/new-check";
import { Title } from "@/ui/title";

export const metadata: Metadata = { title: "Run your own check" };

/** Formatted here in UTC, so the server and the browser show the same day. */
const day = (iso: string): string => new Intl.DateTimeFormat("en-US", { dateStyle: "long", timeZone: "UTC" }).format(new Date(iso));

export default async function NewCheckPage({ searchParams }: { searchParams: Promise<{ after?: string | string[] }> }) {
  const { after } = await searchParams;
  const found = typeof after === "string" ? await loadAudit(after) : null;
  // Only like can be compared with like, and paid pictures are bought again from the command line only.
  const old = found?.mode === "simulated" ? found : null;
  const { judges, replay, store } = getApp();
  const saved = old ? null : await replay.summary();
  if (found?.mode === "live" && !isJudgeCheck(found.id)) return <PaidRecheck id={found.id} command={recheckCommand(found)} />;
  return (
    <div className="wrap pt-6 lg:pt-10">
      {old ? <Title fib="Cheek again">Check again</Title> : <Title fib="Run your own cheek">Run your own check</Title>}
      <p className="mt-4 max-w-[62ch] text-lg">Choose products and people. We dress everyone in the test shirt first, then in your products, and judge every preview.</p>
      <NewCheck
        judge={!old && judges.offered ? { people: SENT_PEOPLE.map((p) => p.id), left: await judges.left() } : null}
        keepsForHours={store.keepsForHours ?? null}
        products={PRODUCTS.map((p) => ({ id: p.id, name: p.name }))}
        people={SAMPLE_PEOPLE.map((p) => p.id)}
        baseline={old ? { id: old.id, name: old.name, productIds: old.productIds, personIds: old.personIds.filter((id) => SAMPLE_PEOPLE.some((p) => p.id === id)) } : null}
        saved={saved ? { productIds: saved.productIds, personIds: saved.personIds, repeats: saved.repeats, made: day(saved.from) === day(saved.to) ? `on ${day(saved.from)}` : `between ${day(saved.from)} and ${day(saved.to)}` } : null}
      />
    </div>
  );
}

const PaidRecheck = ({ id, command }: { id: string; command: string | null }) => (
  <div className="wrap pt-6 lg:pt-10">
    <Title fib="Cheek again">Check again</Title>
    <p className="mt-4 max-w-[62ch] text-lg">This check used paid Clothsy pictures, so new ones are bought from the command line. {command ? "This command shows the price and sends nothing." : "It has been checked again as often as one plan allows. Start a new check with live-check."}</p>
    {command && <pre tabIndex={0} aria-label="Command" className="code mt-6 max-w-4xl"><code>{command}</code></pre>}
    <p className="mt-6"><Link href={`/audits/${id}`} className="underline">Back to the check</Link></p>
  </div>
);
