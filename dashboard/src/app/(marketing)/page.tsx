import * as React from "react";
import Link from "next/link";
import {
  ArrowRight,
  BookOpenText,
  CheckCircle2,
  ExternalLink,
  Headphones,
  ShieldCheck,
} from "lucide-react";
import { Logo } from "@/components/logo";
import { Button } from "@/components/ui/button";
import { FeatureGrid } from "@/components/marketing/feature-grid";
import { PricingCards } from "@/components/marketing/pricing-cards";
import { MarketingHeader } from "@/components/marketing/marketing-header";
import { BRAND } from "@/lib/brand";

export default function LandingPage() {
  return (
    <div className="min-h-screen">
      <MarketingHeader />

      <main>
        {/* hero-wrapper fills the first viewport: centered hero on top, metric bar pinned to
            the bottom edge. The dot field itself is mounted once, globally, in the marketing
            layout (position: fixed covers the whole page regardless of nesting). */}
        <div className="hero-wrapper">
          <div className="hero-center container">
            <div className="hero-badge inline-flex items-center gap-2 rounded-full border border-white/10 bg-white/[0.03] px-3 py-1.5 text-xs font-semibold text-success">
              <ShieldCheck className="size-3.5" /> Discord Operations Suite
            </div>

            <h1 className="hero-title max-w-3xl font-display text-4xl font-extrabold leading-[1.08] tracking-[-0.045em] text-snow sm:text-5xl lg:text-[3.4rem]">
              Run your community
              <br />
              from one clear control room.
            </h1>

            <p className="hero-subtitle text-base leading-7 text-muted-foreground sm:text-lg">
              {BRAND.name} keeps moderation, security, tickets, member journeys, and daily server work in one focused workspace.
            </p>

            <div className="hero-actions">
              <Button asChild size="lg">
                <Link href="/servers">
                  Open Dashboard <ArrowRight className="size-4" />
                </Link>
              </Button>
              <Button asChild size="lg" variant="secondary" className="border border-white/10">
                <Link href={BRAND.commandsUrl}>
                  <BookOpenText className="size-5" /> Command Reference
                </Link>
              </Button>
            </div>

            <p className="flex flex-wrap items-center justify-center gap-x-2 gap-y-2 text-sm text-muted-foreground">
              {["Fast Discord sign-in", "Demo mode ready", "Configuration stays intact"].map((item, i) => (
                <React.Fragment key={item}>
                  {i > 0 && <span className="text-muted-foreground/50">·</span>}
                  <span className="inline-flex items-center gap-1.5">
                    <CheckCircle2 className="size-3.5 text-success" /> {item}
                  </span>
                </React.Fragment>
              ))}
            </p>
          </div>

          <div aria-label="Platform summary" className="metric-bar">
            {[
              { value: "20+", label: "Operational modules" },
              { value: "24/7", label: "Server controls" },
              { value: "One", label: "Shared workspace" },
              { value: "Live", label: "Configuration status", live: true },
            ].map((stat, i) => (
              <div
                key={stat.label}
                className={i > 0 ? "flex flex-col items-center justify-center border-l border-white/[0.08] px-4 py-6 text-center" : "flex flex-col items-center justify-center px-4 py-6 text-center"}
              >
                {stat.live ? (
                  <p className="flex items-center justify-center gap-2 text-xl font-bold text-success">
                    <span className="size-2 rounded-full bg-success" /> {stat.value}
                  </p>
                ) : (
                  <p className="text-xl font-bold text-snow">{stat.value}</p>
                )}
                <p className="mt-1 text-xs text-muted-foreground">{stat.label}</p>
              </div>
            ))}
          </div>
        </div>

        <section id="features" className="py-20 sm:py-24">
          <div className="container">
            <div className="mb-10 grid gap-5 lg:grid-cols-[0.7fr_1fr] lg:items-end">
              <div>
                <p className="text-xs font-semibold uppercase tracking-[0.2em] text-success">Control surface</p>
                <h2 className="mt-3 max-w-lg font-display text-3xl font-bold tracking-tight text-snow sm:text-4xl">
                  The daily work is visible, organized, and close at hand.
                </h2>
              </div>
              <p className="max-w-xl text-sm leading-7 text-muted-foreground lg:justify-self-end">
                Each module has a clear job, a consistent save flow, and enough context to make changes without guessing what happens next.
              </p>
            </div>
            <FeatureGrid />
          </div>
        </section>

        <section className="border-y border-border bg-card py-20 sm:py-24">
          <div className="container grid gap-8 lg:grid-cols-3">
            <div className="lg:pr-8">
              <p className="text-xs font-semibold uppercase tracking-[0.2em] text-success">Working method</p>
              <h2 className="mt-3 text-3xl font-bold tracking-tight text-snow">From sign-in to a configured server.</h2>
              <p className="mt-4 text-sm leading-7 text-muted-foreground">
                The workflow follows how community teams actually operate. Pick a server, inspect status, make a targeted change, and save it once.
              </p>
            </div>
            {[
              { n: "01", title: "Select the right workspace", body: "See manageable servers first, installation status, member counts, and access state before entering." },
              { n: "02", title: "Work from live context", body: "Server identity, plan, bot state, module access, and unsaved changes stay visible while you work." },
            ].map((step) => (
              <div key={step.n} className="rounded-xl border border-border bg-background p-6">
                <span className="font-mono text-xs font-semibold text-success">{step.n}</span>
                <h3 className="mt-8 text-lg font-semibold text-snow">{step.title}</h3>
                <p className="mt-2 text-sm leading-6 text-muted-foreground">{step.body}</p>
              </div>
            ))}
          </div>
        </section>

        <section id="pricing" className="py-20 sm:py-24">
          <div className="container">
            <div className="mx-auto mb-10 max-w-2xl text-center">
              <p className="text-xs font-semibold uppercase tracking-[0.2em] text-success">Plans</p>
              <h2 className="mt-3 font-display text-3xl font-bold text-snow sm:text-4xl">Start with the controls you need.</h2>
              <p className="mt-4 text-muted-foreground">Move up when your team and community operations grow.</p>
            </div>
            <PricingCards />
          </div>
        </section>

        <section className="border-t border-border py-16">
          <div className="container">
            <div className="grid gap-6 rounded-xl border border-border bg-card p-6 sm:p-8 lg:grid-cols-[1fr_auto] lg:items-center">
              <div>
                <div className="flex items-center gap-2 text-success">
                  <Headphones className="size-5" />
                  <span className="text-xs font-semibold uppercase tracking-[0.18em]">Indian Hub support</span>
                </div>
                <h2 className="mt-3 text-2xl font-bold text-snow">Need a hand with setup or a command?</h2>
                <p className="mt-2 text-sm text-muted-foreground">Use the command reference for quick answers or join the support server for direct help.</p>
              </div>
              <div className="flex flex-col gap-2 sm:flex-row">
                <Button asChild variant="secondary">
                  <Link href={BRAND.commandsUrl}>Command Reference</Link>
                </Button>
                <Button asChild>
                  <a href={BRAND.supportUrl} target="_blank" rel="noreferrer">
                    Open Support <ExternalLink className="size-4" />
                  </a>
                </Button>
              </div>
            </div>
          </div>
        </section>
      </main>

      <footer className="border-t border-border bg-card py-8">
        <div className="container flex flex-col gap-6 text-sm text-muted-foreground sm:flex-row sm:items-center sm:justify-between">
          <Logo size="sm" />
          <p>© {new Date().getFullYear()} {BRAND.shortName}. Discord operations, clearly managed.</p>
          <div className="flex flex-wrap gap-5">
            <Link href="/commands" className="hover:text-snow">Commands</Link>
            <a href={BRAND.supportUrl} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 hover:text-snow">Support <ExternalLink className="size-3" /></a>
            <Link href="/privacy" className="hover:text-snow">Privacy</Link>
            <Link href="/terms" className="hover:text-snow">Terms</Link>
          </div>
        </div>
      </footer>
    </div>
  );
}
