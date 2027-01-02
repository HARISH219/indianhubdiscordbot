import Link from "next/link";
import { ExternalLink } from "lucide-react";
import { Logo } from "@/components/logo";
import { BRAND } from "@/lib/brand";

export const metadata = { title: "Privacy Policy — Indian Hub Dashboard" };

export default function PrivacyPage() {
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
        <h1 className="mt-3 font-display text-3xl font-bold text-snow">Privacy Policy</h1>
        <p className="mt-2 text-sm text-muted-foreground">Placeholder document for local development.</p>
        <div className="mt-8 space-y-5 rounded-xl border border-border bg-card p-6 text-sm leading-7 text-frost sm:p-8">
          <p>Indian Hub Dashboard stores only the data required to provide the dashboard: your Discord user ID, username, avatar, and the guilds you can manage. Access tokens are kept in a secure server-side session and never exposed to the browser.</p>
          <p>We do not sell your data. Server configuration is retained according to your configured retention policy. You may request deletion of your account and associated data at any time.</p>
          <p>This is placeholder legal text. Replace it with your production policy before launch.</p>
        </div>
        <p className="mt-6 text-sm text-muted-foreground">
          Privacy request?{" "}<a href={BRAND.supportUrl} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 text-frost hover:text-snow hover:underline">Contact Support <ExternalLink className="size-3.5" /></a>
        </p>
      </article>
    </main>
  );
}
