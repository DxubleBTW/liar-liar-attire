"use client";
import Link from "next/link";

export default function ErrorPage({ reset }: { error: Error; reset: () => void }) {
  return (
    <div className="wrap pt-20" role="alert">
      <h1 className="text-[clamp(2.4rem,6vw,5rem)]">Something broke on our side</h1>
      <p className="mt-4 max-w-[56ch] text-lg">Nothing you did, and no check was lost. Try the page again.</p>
      <div className="mt-8 flex flex-wrap gap-3">
        <button type="button" className="btn" onClick={reset}>Try again</button>
        <Link href="/" prefetch={false} className="btn btn-plain">Go to the first page</Link>
      </div>
    </div>
  );
}
