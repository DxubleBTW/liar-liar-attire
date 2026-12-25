"use client";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useRef } from "react";

interface NavLink { href: string; label: string }

/** The page you are on, or the check that a piece of evidence belongs to. */
const covers = (href: string, path: string): boolean => path === href || path.startsWith(`${href}/`);

export function NavLinks({ links, className, onGo }: { links: readonly NavLink[]; className: string; onGo?: () => void }) {
  const path = usePathname();
  return links.map((l) => <Link key={l.href} href={l.href} {...(onGo && { onClick: onGo })} aria-current={covers(l.href, path) ? "page" : undefined} className={className}>{l.label}</Link>);
}

/** The links behind one button on narrow screens. The browser's own popover handles Escape and clicks outside. */
export function SiteMenu({ links }: { links: readonly NavLink[] }) {
  const menu = useRef<HTMLDivElement>(null);
  return (
    <div className="lg:hidden">
      <button type="button" popoverTarget="site-menu" className="-mr-2 flex min-h-11 items-center gap-2 px-2 font-semibold">
        <svg viewBox="0 0 20 20" className="size-5" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true"><path d="M3 6.5h14M3 13.5h14" /></svg>
        Menu
      </button>
      <div ref={menu} id="site-menu" popover="auto" className="site-menu">
        <nav aria-label="Main" className="grid p-3"><NavLinks links={links} onGo={() => menu.current?.hidePopover()} className="flex min-h-12 items-center rounded-lg px-4 text-lg font-medium no-underline active:bg-chip aria-[current]:bg-chip" /></nav>
      </div>
    </div>
  );
}
