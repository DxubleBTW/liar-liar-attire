import Link from "next/link";
import { NavLinks, SiteMenu } from "./site-menu";

/** The test shirt with four squares on it, and the one that fibbed. */
export const Mark = ({ className = "size-9" }: { className?: string }) => (
  <svg viewBox="0 0 36 36" className={`${className} shrink-0`} aria-hidden="true">
    <path d="M12.6 4.5C14 7.6 22 7.6 23.4 4.5l8.9 4.1 2.2 8.9-6.4 1.9V32H7.9V19.4l-6.4-1.9 2.2-8.9Z" fill="var(--ice)" />
    <path d="M12.8 12.4h3.1a1.4 1.4 0 0 1 1.4 1.4v3.1a1.4 1.4 0 0 1-1.4 1.4h-3.1a1.4 1.4 0 0 1-1.4-1.4v-3.1a1.4 1.4 0 0 1 1.4-1.4Zm7.5 0h3.1a1.4 1.4 0 0 1 1.4 1.4v3.1a1.4 1.4 0 0 1-1.4 1.4h-3.1a1.4 1.4 0 0 1-1.4-1.4v-3.1a1.4 1.4 0 0 1 1.4-1.4ZM12.8 20h3.1a1.4 1.4 0 0 1 1.4 1.4v3.1a1.4 1.4 0 0 1-1.4 1.4h-3.1a1.4 1.4 0 0 1-1.4-1.4v-3.1a1.4 1.4 0 0 1 1.4-1.4Z" fill="var(--night-dim)" />
    <rect x="19.9" y="21.4" width="6.4" height="6.4" rx="1.5" transform="rotate(16 23.1 24.6)" fill="var(--hot)" />
  </svg>
);

export const LINKS = [
  { href: "/audits/sample-update", label: "Sample check" },
  { href: "/audits/clothsy-real", label: "Real check" },
  { href: "/shop", label: "Sample shop" },
  { href: "/shirt", label: "Test shirt" },
  { href: "/method", label: "How we measure" },
] as const;

export function SiteHeader() {
  return (
    <header className="no-print relative z-30">
      <div className="wide flex h-16 items-center justify-between gap-6">
        {/* Not prefetched: the home page asks for its shirts early, and every page would then download them. */}
        <Link href="/" prefetch={false} className="flex min-h-11 items-center gap-2 font-display text-[1.05rem] leading-none no-underline">
          <Mark />
          Liar Liar Attire
        </Link>
        <nav aria-label="Main" className="site-nav -mr-3 hidden items-center lg:flex"><NavLinks links={LINKS} className="flex min-h-11 items-center px-3 font-medium no-underline" /></nav>
        <SiteMenu links={[...LINKS, { href: "/audits/new", label: "Run your own check" }]} />
      </div>
    </header>
  );
}

export function SiteFooter() {
  return (
    <footer className="no-print bg-night-deep">
      <div className="wide grid gap-x-16 gap-y-12 pb-14 pt-16 lg:grid-cols-[1.5fr_1fr]">
        <div>
          <p className="max-w-[16ch] font-display text-[clamp(1.75rem,3.4vw,2.75rem)] leading-[1.05] text-balance">AI try-on can fib. Your shop doesn&rsquo;t have to.</p>
          <p className="mt-6 max-w-[58ch] text-soft">
            Everything in the sample is made up to show how the check works: the people, the shop and the fibs. It says nothing about Clothsy or any other try-on engine. The real check is separate. Clothsy made those pictures and we saved them unchanged.
          </p>
          <p className="mt-3 max-w-[58ch] text-soft">Made for HackTheFashion Global&rsquo;26. Built on the Clothsy API, not run or endorsed by Clothsy.</p>
        </div>
        <ul className="grid content-start sm:grid-cols-2 lg:grid-cols-1">
          {[...LINKS, { href: "/audits/new", label: "Run your own check" }, { href: "/try", label: "Try one photo" }].map((l) => (
            <li key={l.href}><Link href={l.href} className="inline-flex min-h-11 items-center text-lg no-underline underline-offset-4 hover:underline">{l.label}</Link></li>
          ))}
        </ul>
      </div>
    </footer>
  );
}
