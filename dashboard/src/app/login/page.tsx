"use client";

import * as React from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { signIn, useSession } from "next-auth/react";
import { ArrowLeft, BookOpenText, ExternalLink, Loader2, LockKeyhole, ShieldCheck } from "lucide-react";
import { Logo } from "@/components/logo";
import { Button } from "@/components/ui/button";
import { DiscordIcon } from "@/components/icons";
import { BRAND } from "@/lib/brand";

export default function LoginPage() {
  const router = useRouter();
  const params = useSearchParams();
  const { status } = useSession();
  const [loading, setLoading] = React.useState(false);
  const [problem, setProblem] = React.useState<string | null>(null);
  const [redirectUri, setRedirectUri] = React.useState("");

  React.useEffect(() => {
    setRedirectUri(`${window.location.origin}/api/auth/callback/discord`);
  }, []);

  React.useEffect(() => {
    if (status === "authenticated") router.replace("/servers");
  }, [status, router]);

  const handleLogin = async () => {
    setLoading(true);
    setProblem(null);
    try {
      const result = await signIn("discord", {
        callbackUrl: "/servers",
        redirect: false,
      });
      if (!result) {
        setProblem("Sign-in didn't start. The Discord provider may not be configured.");
        return;
      }
      if (result.error) {
        setProblem(`Discord rejected the sign-in: ${result.error}`);
        return;
      }
      if (result.url) {
        window.location.href = result.url;
        return;
      }
      setProblem("Sign-in returned no redirect URL.");
    } catch (error) {
      setProblem((error as Error).message || "Unexpected error starting sign-in.");
    } finally {
      setLoading(false);
    }
  };

  return (
    <main className="relative z-10 grid min-h-screen lg:grid-cols-[1.05fr_0.95fr]">
      <section className="hidden border-r border-border bg-card p-10 lg:flex lg:flex-col lg:justify-between xl:p-14">
        <Logo />

        <div className="max-w-xl py-14">
          <p className="text-xs font-semibold uppercase tracking-[0.2em] text-success">Secure workspace access</p>
          <h1 className="mt-4 text-4xl font-bold leading-tight tracking-[-0.035em] text-snow xl:text-5xl">
            Your server operations start with one Discord sign-in.
          </h1>
          <p className="mt-5 max-w-lg text-base leading-7 text-muted-foreground">
            Continue with the account that manages your Discord servers. Indian Hub only requests the access needed to show and configure eligible workspaces.
          </p>

          <div className="mt-10 grid gap-3">
            {[
              { icon: LockKeyhole, title: "OAuth2 authentication", text: "Your Discord password never enters this dashboard." },
              { icon: ShieldCheck, title: "Permission-aware access", text: "Only servers and controls available to your account are shown." },
            ].map((item) => (
              <div key={item.title} className="flex gap-3 rounded-xl border border-border bg-background p-4">
                <div className="grid size-9 shrink-0 place-items-center rounded-[10px] border border-white/10 bg-white/[0.04] text-foreground">
                  <item.icon className="size-4" />
                </div>
                <div>
                  <p className="text-sm font-semibold text-snow">{item.title}</p>
                  <p className="mt-1 text-xs leading-5 text-muted-foreground">{item.text}</p>
                </div>
              </div>
            ))}
          </div>
        </div>

        <div className="flex items-center gap-5 text-sm text-muted-foreground">
          <Link href="/commands" className="inline-flex items-center gap-1.5 hover:text-snow">
            <BookOpenText className="size-4" /> Commands
          </Link>
          <a href={BRAND.supportUrl} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1.5 hover:text-snow">
            Support <ExternalLink className="size-3.5" />
          </a>
        </div>
      </section>

      <section className="flex min-h-screen flex-col px-4 py-5 sm:px-8 lg:px-12">
        <div className="flex items-center justify-between lg:justify-end">
          <Logo size="sm" className="lg:hidden" />
          <Button asChild variant="ghost" size="sm">
            <Link href="/"><ArrowLeft className="size-4" /> Home</Link>
          </Button>
        </div>

        <div className="mx-auto flex w-full max-w-md flex-1 items-center py-10">
          <div className="w-full rounded-xl border border-border bg-card p-6 shadow-glass sm:p-8">
            <div className="mb-7">
              <span className="inline-flex rounded-md border border-success/25 bg-success/10 px-2 py-1 text-[10px] font-semibold uppercase tracking-wider text-success">
                Dashboard access
              </span>
              <h2 className="mt-4 text-2xl font-bold text-snow">Sign in to {BRAND.shortName}</h2>
              <p className="mt-2 text-sm leading-6 text-muted-foreground">
                Use Discord to open your server workspace and continue where you left off.
              </p>
            </div>

            {params.get("error") && (
              <div className="mb-4 rounded-[10px] border border-destructive/30 bg-destructive/10 p-3 text-left text-sm text-destructive">
                <p className="font-semibold">Sign in failed: {params.get("error")}</p>
                <p className="mt-1 text-destructive/90">
                  If Discord reported an invalid redirect, add this URI under OAuth2 → Redirects:
                </p>
                <code className="mt-2 block break-all rounded-md border border-destructive/20 bg-background p-2 font-mono text-xs text-frost">
                  {redirectUri}
                </code>
              </div>
            )}

            <Button
              onClick={handleLogin}
              disabled={loading}
              variant="discord"
              size="lg"
              className="w-full"
            >
              {loading ? <Loader2 className="size-5 animate-spin" /> : <DiscordIcon className="size-5" />}
              Continue with Discord
            </Button>

            <div className="mt-4 flex items-center gap-2 rounded-[10px] border border-border bg-background px-3 py-2.5 text-xs text-muted-foreground">
              <ShieldCheck className="size-4 shrink-0 text-success" />
              Secure OAuth2. We store only the account and server data required for the dashboard.
            </div>

            <p className="mt-6 text-center text-xs leading-5 text-muted-foreground">
              By continuing you agree to the{" "}
              <Link href="/terms" className="text-frost hover:text-snow hover:underline">Terms</Link> and{" "}
              <Link href="/privacy" className="text-frost hover:text-snow hover:underline">Privacy Policy</Link>.
            </p>
          </div>
        </div>
      </section>
    </main>
  );
}
