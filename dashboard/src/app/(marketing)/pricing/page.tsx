import Link from "next/link";
import { ExternalLink } from "lucide-react";
import { PricingCards } from "@/components/marketing/pricing-cards";
import { MarketingHeader } from "@/components/marketing/marketing-header";
import { BRAND } from "@/lib/brand";

export const metadata = { title: "Pricing — Indian Hub Dashboard" };

export default function PricingPage() {
  return (
    <div className="min-h-screen">
      <MarketingHeader />
      <main className="container py-12 sm:py-16">
        <div className="mx-auto mb-10 max-w-2xl text-center sm:mb-12">
          <p className="text-xs font-semibold uppercase tracking-[0.2em] text-success">Plans</p>
          <h1 className="mt-3 font-display text-3xl font-bold tracking-tight text-snow sm:text-4xl">
            Choose the operating level your server needs.
          </h1>
          <p className="mt-4 text-frost">Start free, keep your configuration, and upgrade as your team grows.</p>
        </div>
        <PricingCards />
        <p className="mt-10 text-center text-sm text-muted-foreground">
          Need help choosing?{" "}
          <a href={BRAND.supportUrl} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 text-frost hover:text-snow hover:underline">
            Ask Indian Hub Support <ExternalLink className="size-3.5" />
          </a>{" "}
          or review the <Link href="/commands" className="text-frost hover:text-snow hover:underline">Command Reference</Link>.
        </p>
      </main>
    </div>
  );
}
