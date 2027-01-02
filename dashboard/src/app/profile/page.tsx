"use client";

import * as React from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useSession, signOut } from "next-auth/react";
import { ArrowLeft, ExternalLink, LifeBuoy, LogOut, Shield } from "lucide-react";
import { Logo } from "@/components/logo";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { BRAND } from "@/lib/brand";
import { userAvatarUrl } from "@/lib/utils";

export default function ProfilePage() {
  const router = useRouter();
  const { data: session, status } = useSession();

  React.useEffect(() => {
    if (status === "unauthenticated") router.replace("/login");
  }, [status, router]);

  const user = session?.user;
  if (!user) return null;
  const avatar = userAvatarUrl(user.discordId, user.avatar, "0", 128);

  return (
    <div className="relative z-10 min-h-screen">
      <header className="border-b border-border bg-card">
        <div className="container flex h-16 items-center justify-between">
          <Logo size="sm" />
          <Button asChild variant="ghost" size="sm"><Link href="/servers"><ArrowLeft className="size-4" /> Servers</Link></Button>
        </div>
      </header>

      <main className="container max-w-2xl py-10 sm:py-12">
        <div className="mb-6">
          <p className="text-xs font-semibold uppercase tracking-[0.2em] text-success">Account</p>
          <h1 className="mt-2 text-2xl font-bold text-snow">Discord profile</h1>
          <p className="mt-1 text-sm text-muted-foreground">Identity and access used across Indian Hub workspaces.</p>
        </div>

        <Card className="p-6 sm:p-8">
          <div className="flex flex-col gap-5 sm:flex-row sm:items-center">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src={avatar} alt="" className="size-20 rounded-xl border border-border" />
            <div className="min-w-0">
              <h2 className="truncate text-2xl font-bold text-snow">{user.globalName ?? user.username}</h2>
              <p className="text-sm text-muted-foreground">@{user.username}</p>
              <div className="mt-3 flex flex-wrap gap-2">
                {user.isAdmin && <Badge><Shield className="size-3" /> Indian Hub Admin</Badge>}
                <Badge variant="secondary" className="font-mono">{user.discordId}</Badge>
              </div>
            </div>
          </div>
        </Card>

        <Card className="mt-6">
          <CardHeader><CardTitle>Account actions</CardTitle></CardHeader>
          <CardContent className="space-y-2">
            {user.isAdmin && (
              <Button asChild variant="secondary" className="w-full justify-start"><Link href="/admin"><Shield className="size-4" /> Open admin dashboard</Link></Button>
            )}
            <Button asChild variant="secondary" className="w-full justify-start">
              <a href={BRAND.supportUrl} target="_blank" rel="noreferrer"><LifeBuoy className="size-4" /> Support <ExternalLink className="ml-auto size-3.5" /></a>
            </Button>
            <Button variant="ghost" className="w-full justify-start text-destructive hover:bg-destructive/10" onClick={() => signOut({ callbackUrl: "/" })}>
              <LogOut className="size-4" /> Sign out
            </Button>
          </CardContent>
        </Card>
      </main>
    </div>
  );
}
