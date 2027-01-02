"use client";

import { AlertTriangle, ExternalLink } from "lucide-react";
import { Button } from "@/components/ui/button";
import { BRAND } from "@/lib/brand";

export default function GlobalError({
  error,
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  return (
    <main className="relative z-10 grid min-h-screen place-items-center bg-background p-4">
      <div className="w-full max-w-lg rounded-xl border border-border bg-card p-8 text-center shadow-glass">
        <div className="mx-auto grid size-12 place-items-center rounded-[10px] border border-destructive/25 bg-destructive/10">
          <AlertTriangle className="size-6 text-destructive" />
        </div>
        <h1 className="mt-5 text-2xl font-bold text-snow">The dashboard hit an unexpected error.</h1>
        <p className="mx-auto mt-2 max-w-md text-sm leading-6 text-muted-foreground">
          Retry the request. If it fails again, send the reference below to Indian Hub Support.
        </p>
        {error.digest && (
          <p className="mx-auto mt-4 w-fit rounded-md border border-border bg-background px-2.5 py-1.5 font-mono text-xs text-muted-foreground">
            Ref: {error.digest}
          </p>
        )}
        <div className="mt-6 flex flex-col justify-center gap-2 sm:flex-row">
          <Button onClick={reset}>Try again</Button>
          <Button variant="secondary" onClick={() => (window.location.href = "/")}>Go home</Button>
          <Button asChild variant="ghost">
            <a href={BRAND.supportUrl} target="_blank" rel="noreferrer">Support <ExternalLink className="size-4" /></a>
          </Button>
        </div>
      </div>
    </main>
  );
}
