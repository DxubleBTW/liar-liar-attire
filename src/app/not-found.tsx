import Link from "next/link";
import { Tile } from "@/ui/tile";
import { Title } from "@/ui/title";

export default function NotFound() {
  return (
    <div className="wrap pt-14 lg:pt-20">
      <p aria-hidden="true" className="mb-9 flex gap-[0.22em] text-[clamp(3.2rem,9vw,6.5rem)]"><Tile tone="violet" className="tile-turn">4</Tile><span className="tile-hole" /><Tile tone="note" className="tile-turn">4</Tile></p>
      <Title long fib="This page is hissing">This page is missing</Title>
      <p className="mt-4 max-w-[56ch] text-lg">Not moved, not hidden, just not here. If you were looking for a check, it may have been deleted or its time ran out.</p>
      <div className="mt-8 flex flex-wrap gap-3">
        <Link href="/" prefetch={false} className="btn">Go to the first page</Link>
        <Link href="/audits/sample-update" className="btn btn-plain">Open the sample check</Link>
      </div>
    </div>
  );
}
