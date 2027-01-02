"use client";

import * as React from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { ArrowRight, ExternalLink, Menu, X } from "lucide-react";
import { Logo } from "@/components/logo";
import { Button } from "@/components/ui/button";
import { BRAND } from "@/lib/brand";
import { cn } from "@/lib/utils";

const links = [
  { label: "Home", href: "/", external: false, match: (path: string) => path === "/" },
  { label: "Commands", href: BRAND.commandsUrl, external: false, match: (path: string) => path.startsWith("/commands") },
  { label: "Features", href: "/#features", external: false, match: () => false },
  { label: "Pricing", href: "/pricing", external: false, match: (path: string) => path === "/pricing" },
  { label: "Support", href: BRAND.supportUrl, external: true, match: () => false },
] as const;

export function MarketingHeader() {
  const pathname = usePathname();
  const [open, setOpen] = React.useState(false);

  React.useEffect(() => setOpen(false), [pathname]);

  return (
    <header className="sticky top-0 z-50 border-b border-white/[0.08] bg-background/90 backdrop-blur">
      <div className="container flex h-16 items-center justify-between gap-4">
        <Link href="/" aria-label={`${BRAND.shortName} home`} className="shrink-0">
          <Logo size="sm" />
        </Link>

        <nav className="absolute left-1/2 hidden -translate-x-1/2 items-center gap-7 lg:flex" aria-label="Main navigation">
          {links.map((link) => {
            const active = link.match(pathname);
            const className = cn(
              "inline-flex items-center gap-1 text-sm font-medium tracking-[-0.01em] transition-colors",
              active ? "text-snow" : "text-muted-foreground hover:text-snow"
            );
            if (link.external) {
              return (
                <a key={link.label} href={link.href} target="_blank" rel="noreferrer" className={className}>
                  {link.label} <span aria-hidden="true">↗</span>
                </a>
              );
            }
            return (
              <Link key={link.label} href={link.href} aria-current={active ? "page" : undefined} className={className}>
                {link.label}
              </Link>
            );
          })}
        </nav>

        <div className="flex shrink-0 items-center gap-2">
          <Button asChild size="sm" variant="pill" className="hidden sm:inline-flex">
            <Link href="/servers">
              Open Dashboard <ArrowRight className="size-4" />
            </Link>
          </Button>
          <button
            type="button"
            onClick={() => setOpen((current) => !current)}
            aria-label={open ? "Close menu" : "Open menu"}
            aria-expanded={open}
            className="grid size-10 place-items-center rounded-[10px] border border-white/10 bg-white/[0.03] text-snow lg:hidden"
          >
            {open ? <X className="size-5" /> : <Menu className="size-5" />}
          </button>
        </div>
      </div>

      {open && (
        <nav className="border-t border-white/[0.08] bg-card p-3 lg:hidden" aria-label="Mobile navigation">
          <div className="container grid gap-1 p-0">
            {links.map((link) => {
              const active = link.match(pathname);
              const className = cn(
                "flex min-h-11 items-center justify-between rounded-[10px] px-3 text-sm font-medium",
                active ? "text-snow" : "text-frost hover:bg-white/[0.04] hover:text-snow"
              );
              if (link.external) {
                return (
                  <a key={link.label} href={link.href} target="_blank" rel="noreferrer" className={className}>
                    {link.label} <ExternalLink className="size-4" />
                  </a>
                );
              }
              return (
                <Link key={link.label} href={link.href} className={className}>
                  {link.label}
                </Link>
              );
            })}
            <Button asChild variant="pill" className="mt-2 w-full sm:hidden">
              <Link href="/servers">Open Dashboard <ArrowRight className="size-4" /></Link>
            </Button>
          </div>
        </nav>
      )}
    </header>
  );
}
