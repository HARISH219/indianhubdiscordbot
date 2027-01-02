import Link from "next/link";
import { ExternalLink, RouteOff } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Logo } from "@/components/logo";
import { BRAND } from "@/lib/brand";

export default function NotFound() {
  return (
    <main className="relative z-10 grid min-h-screen place-items-center bg-background p-4">
      <div className="w-full max-w-lg rounded-xl border border-border bg-card p-8 text-center shadow-glass sm:p-10">
        <Logo size="sm" className="justify-center" />
        <div className="mx-auto mt-8 grid size-12 place-items-center rounded-[10px] border border-destructive/25 bg-destructive/10 text-destructive">
          <RouteOff className="size-6" />
        </div>
        <p className="mt-6 font-mono text-xs font-semibold tracking-[0.2em] text-destructive">ERROR 404</p>
        <h1 className="mt-2 text-3xl font-bold tracking-tight text-snow">This route is not available.</h1>
        <p className="mx-auto mt-3 max-w-sm text-sm leading-6 text-muted-foreground">
          The page may have moved, or the address may be incomplete. Return to the dashboard or ask the support team for help.
        </p>
        <div className="mt-7 flex flex-col justify-center gap-2 sm:flex-row">
          <Button asChild><Link href="/">Back to home</Link></Button>
          <Button asChild variant="secondary">
            <a href={BRAND.supportUrl} target="_blank" rel="noreferrer">Support <ExternalLink className="size-4" /></a>
          </Button>
        </div>
      </div>
    </main>
  );
}
