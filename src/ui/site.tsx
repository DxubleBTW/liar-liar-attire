import Link from "next/link";

/** A numbered square with a burnt corner. */
export const Mark = ({ className = "size-8" }: { className?: string }) => (
  <svg viewBox="0 0 32 32" className={className} aria-hidden="true">
    <path d="M2 2h28v17.5l-2.6 1.7-1.2 3.2-3.3.6-1.5 3.2-3.4-.2L16 30H2Z" fill="#16131c" />
    <path d="M30 21.5l-2 1.2-1.3 3-3.2.8-1.4 3-3.1.1" fill="none" stroke="#f4430e" strokeWidth="2.2" strokeLinecap="round" />
    <path d="M8 8h3.4v12H16v3.2H8Z" fill="#f5f2ea" />
  </svg>
);

const LINKS = [
  { href: "/audits/sample-update", label: "Sample check", short: "Sample" },
  { href: "/audits/clothsy-real", label: "Real check", short: "Real" },
  { href: "/shop", label: "Sample shop", short: "Shop" },
  { href: "/shirt", label: "Test shirt", short: "Shirt" },
  { href: "/method", label: "How we measure", short: "Method" },
];

export function SiteHeader() {
  return (
    <header className="no-print relative z-20 border-b border-line bg-paper">
      <div className="wrap flex flex-wrap items-center justify-between gap-x-6 gap-y-1 py-3">
        {/* Not prefetched: the home page asks for its large shirt picture early, and every page would then download it. */}
        <Link href="/" prefetch={false} className="flex min-h-11 items-center gap-2.5 font-display text-xl font-extrabold leading-none tracking-tight no-underline">
          <Mark />
          Liar Liar Attire
        </Link>
        <nav aria-label="Main" className="-mx-2 flex flex-wrap items-center text-[0.98rem]">
          {LINKS.map((l) => (
            <Link key={l.href} href={l.href} className="flex min-h-11 items-center px-2 underline-offset-4 hover:underline md:px-3"><span className="sm:hidden">{l.short}</span><span className="hidden sm:inline">{l.label}</span></Link>
          ))}
        </nav>
      </div>
    </header>
  );
}

export function SiteFooter() {
  return (
    <footer className="no-print mt-24 bg-ink text-sheet">
      <div className="wrap grid gap-10 py-14 md:grid-cols-[1.4fr_1fr]">
        <div className="max-w-[56ch]">
          <p className="font-display text-2xl font-extrabold">AI try-on can fib. Your shop doesn&rsquo;t have to.</p>
          <p className="mt-4 text-[#cfc9d6]">
            Everything in the sample is simulated. We drew the people, made up the shop and planted the fibs to show how the check works. None of it is a measurement of Clothsy or of any other try-on engine. The real check is separate: Clothsy made those pictures, and we saved them unchanged.
          </p>
          <p className="mt-3 text-[#cfc9d6]">Made for HackTheFashion Global&rsquo;26. Built on the Clothsy API, not run or endorsed by Clothsy.</p>
        </div>
        <ul className="grid content-start gap-1 text-[1.02rem] md:justify-self-end">
          {[...LINKS, { href: "/audits/new", label: "Run your own check" }, { href: "/try", label: "Try one photo" }].map((l) => (
            <li key={l.href}><Link href={l.href} className="inline-flex min-h-11 items-center underline decoration-[#6c6478] hover:decoration-sheet">{l.label}</Link></li>
          ))}
        </ul>
      </div>
    </footer>
  );
}
