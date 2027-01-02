import Link from "next/link";
import { ExternalLink } from "lucide-react";
import { Logo } from "@/components/logo";
import { BRAND } from "@/lib/brand";

export const metadata = { title: "Terms of Service — Indian Hub Dashboard" };

export default function TermsPage() {
  return (
    <main className="min-h-screen">
      <header className="border-b border-border bg-card">
        <div className="container flex h-16 items-center justify-between">
          <Link href="/"><Logo size="sm" /></Link>
          <Link href="/" className="text-sm text-muted-foreground hover:text-snow">Back to home</Link>
        </div>
      </header>
      <article className="container max-w-3xl py-12 sm:py-16">
        <p className="text-xs font-semibold uppercase tracking-[0.2em] text-success">Legal</p>
        <h1 className="mt-3 font-display text-3xl font-bold text-snow">Terms of Service</h1>
        <p className="mt-2 text-sm text-muted-foreground">Placeholder document for local development.</p>
        <div className="mt-8 space-y-5 rounded-xl border border-border bg-card p-6 text-sm leading-7 text-frost sm:p-8">
          <p>By using Indian Hub Dashboard you agree to use the service in accordance with Discord&apos;s Terms of Service and Community Guidelines. Premium features require an active subscription.</p>
          <p>Indian Hub Dashboard is provided &quot;as is&quot;. We aim for high availability but do not guarantee uninterrupted service. Destructive actions performed through the dashboard are your responsibility.</p>
          <p>This is placeholder legal text. Replace it with your production terms before launch.</p>
        </div>
        <p className="mt-6 text-sm text-muted-foreground">
          Terms question?{" "}<a href={BRAND.supportUrl} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 text-frost hover:text-snow hover:underline">Contact Support <ExternalLink className="size-3.5" /></a>
        </p>
      </article>
    </main>
  );
}
