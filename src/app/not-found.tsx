import Link from "next/link";

export default function NotFound() {
  return (
    <div className="wrap pt-20">
      <h1 className="text-[clamp(2.4rem,6vw,5rem)]">This page is missing</h1>
      <p className="mt-4 max-w-[56ch] text-lg">Not moved, not hidden, just not here. If you were looking for a check, it may have been deleted or its time ran out.</p>
      <div className="mt-8 flex flex-wrap gap-3">
        <Link href="/" prefetch={false} className="btn">Go to the first page</Link>
        <Link href="/audits/sample-update" className="btn btn-plain">Open the sample check</Link>
      </div>
    </div>
  );
}
