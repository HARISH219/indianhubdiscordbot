"use client";

import * as React from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useSession, signOut } from "next-auth/react";
import {
  ArrowRight,
  BookOpenText,
  Check,
  ExternalLink,
  Info,
  LogOut,
  Plus,
  RefreshCw,
  Search,
  ServerCrash,
} from "lucide-react";
import { Logo } from "@/components/logo";
import { GuildIcon } from "@/components/guild-icon";
import { Card } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Input } from "@/components/ui/input";
import { Skeleton } from "@/components/ui/skeleton";
import { BRAND } from "@/lib/brand";
import { formatNumber, cn } from "@/lib/utils";
import { prefetch } from "@/lib/swr-lite";

interface Guild {
  id: string;
  name: string;
  icon: string | null;
  owner: boolean;
  botInstalled: boolean;
  memberCount: number;
  manageable?: boolean;
}

export default function ServersPage() {
  const router = useRouter();
  const { status } = useSession();
  const [guilds, setGuilds] = React.useState<Guild[] | null>(null);
  const [error, setError] = React.useState<string | null>(null);
  const [demo, setDemo] = React.useState(false);
  const [query, setQuery] = React.useState("");
  const [inviteUrl, setInviteUrl] = React.useState("#");

  React.useEffect(() => {
    if (status === "unauthenticated") router.replace("/login");
  }, [status, router]);

  React.useEffect(() => {
    if (status !== "authenticated") return;
    fetch("/api/guilds")
      .then(async (response) => {
        if (!response.ok) throw new Error((await response.json()).error ?? "Failed");
        return response.json();
      })
      .then((data) => {
        setGuilds(data.guilds);
        setDemo(data.demo);
      })
      .catch((requestError) => setError(requestError.message));
    fetch("/api/invite-url")
      .then((response) => response.json())
      .then((data) => setInviteUrl(data.url))
      .catch(() => {});
  }, [status]);

  const filtered = guilds?.filter((guild) =>
    guild.name.toLowerCase().includes(query.toLowerCase())
  );
  const rank = (guild: Guild) => (guild.manageable && guild.botInstalled ? 0 : guild.manageable ? 1 : 2);
  const sorted = filtered ? [...filtered].sort((first, second) => rank(first) - rank(second)) : undefined;
  const manageableGuilds = sorted?.filter((guild) => guild.manageable) ?? [];
  const otherGuilds = sorted?.filter((guild) => !guild.manageable) ?? [];

  return (
    <div className="relative z-10 min-h-screen">
      <header className="border-b border-border bg-card">
        <div className="container flex h-16 items-center justify-between gap-4">
          <Logo size="sm" />
          <div className="flex items-center gap-1">
            <Button asChild variant="ghost" size="sm" className="hidden sm:inline-flex">
              <Link href="/commands"><BookOpenText className="size-4" /> Commands</Link>
            </Button>
            <Button asChild variant="ghost" size="sm" className="hidden sm:inline-flex">
              <a href={BRAND.supportUrl} target="_blank" rel="noreferrer">
                Support <ExternalLink className="size-3.5" />
              </a>
            </Button>
            <Button variant="ghost" size="sm" onClick={() => signOut({ callbackUrl: "/" })}>
              <LogOut className="size-4" /> <span className="hidden xs:inline">Sign out</span>
            </Button>
          </div>
        </div>
      </header>

      <main className="container py-10 sm:py-12">
        <div className="mx-auto max-w-5xl">
          <div className="flex flex-col gap-6 border-b border-border pb-7 md:flex-row md:items-end md:justify-between">
            <div>
              <div className="flex flex-wrap items-center gap-2">
                <p className="text-xs font-semibold uppercase tracking-[0.2em] text-success">Workspace selection</p>
                {demo && <Badge variant="warning">Demo mode · sample servers</Badge>}
              </div>
              <h1 className="mt-3 font-display text-3xl font-bold tracking-tight text-snow sm:text-4xl">Choose a server to manage</h1>
              <p className="mt-2 max-w-2xl text-sm leading-6 text-muted-foreground">
                Servers you can manage appear first. Installation and access status are shown before you enter the workspace.
              </p>
            </div>

            <div className="flex w-full gap-2 md:max-w-md">
              <div className="relative flex-1">
                <Search className="absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
                <Input
                  placeholder="Search servers…"
                  value={query}
                  onChange={(event) => setQuery(event.target.value)}
                  className="pl-9"
                />
              </div>
              <Button variant="secondary" onClick={() => location.reload()} title="Refresh server list" size="icon">
                <RefreshCw className="size-4" />
              </Button>
            </div>
          </div>

          <div className="pt-7">
            {!guilds && !error && (
              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
                {Array.from({ length: 6 }).map((_, index) => (
                  <Card key={index} className="p-5">
                    <div className="flex items-center gap-3">
                      <Skeleton className="size-12 rounded-[10px]" />
                      <div className="flex-1 space-y-2">
                        <Skeleton className="h-4 w-2/3" />
                        <Skeleton className="h-3 w-1/3" />
                      </div>
                    </div>
                    <Skeleton className="mt-5 h-9 w-full rounded-[10px]" />
                  </Card>
                ))}
              </div>
            )}

            {error && (
              <Card className="mx-auto max-w-md p-8 text-center">
                <ServerCrash className="mx-auto mb-4 size-9 text-destructive" />
                <h2 className="font-semibold text-snow">Couldn&apos;t load your servers</h2>
                <p className="mt-1 break-words text-sm text-muted-foreground">{error}</p>
                <Button onClick={() => location.reload()} className="mt-5">Try again</Button>
              </Card>
            )}

            {filtered && filtered.length > 0 && filtered.every((guild) => !guild.botInstalled) && (
              <div className="mb-6 flex items-start gap-3 rounded-xl border border-border bg-muted p-4">
                <Info className="mt-0.5 size-5 shrink-0 text-frost" />
                <div>
                  <p className="text-sm font-semibold text-snow">Add {BRAND.shortName} to a server to begin</p>
                  <p className="mt-1 text-sm leading-6 text-muted-foreground">
                    You manage {filtered.length} server{filtered.length > 1 ? "s" : ""}, but the bot is not installed {filtered.length > 1 ? "in any of them" : "there"} yet. Use the invite action below, then refresh this page.
                  </p>
                </div>
              </div>
            )}

            {filtered && filtered.length === 0 && (
              <Card className="mx-auto max-w-md p-8 text-center">
                <div className="mx-auto mb-4 grid size-11 place-items-center rounded-[10px] border border-border bg-secondary">
                  <Search className="size-5 text-muted-foreground" />
                </div>
                <h2 className="font-semibold text-snow">No servers found</h2>
                <p className="mt-1 text-sm text-muted-foreground">
                  {query ? "No servers match your search." : "You don't manage any available servers yet."}
                </p>
              </Card>
            )}

            {filtered && filtered.length > 0 && (
              <div className="space-y-8">
                {manageableGuilds.length > 0 && (
                  <section>
                    <div className="mb-3 flex items-center justify-between">
                      <h2 className="text-sm font-semibold text-snow">Available workspaces</h2>
                      <span className="text-xs text-muted-foreground">{manageableGuilds.length} server{manageableGuilds.length === 1 ? "" : "s"}</span>
                    </div>
                    <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
                      {manageableGuilds.map((guild) => (
                        <ServerCard key={guild.id} guild={guild} inviteUrl={inviteUrl} />
                      ))}
                    </div>
                  </section>
                )}

                {otherGuilds.length > 0 && (
                  <section className="border-t border-border pt-6">
                    <div className="mb-3 flex items-center justify-between">
                      <h2 className="text-sm font-semibold text-frost">Other servers</h2>
                      <span className="text-xs text-muted-foreground">No management access</span>
                    </div>
                    <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
                      {otherGuilds.map((guild) => (
                        <ServerCard key={guild.id} guild={guild} inviteUrl={inviteUrl} />
                      ))}
                    </div>
                  </section>
                )}
              </div>
            )}
          </div>
        </div>
      </main>
    </div>
  );
}

function ServerCard({ guild, inviteUrl }: { guild: Guild; inviteUrl: string }) {
  // Fire the same fetch + cache key the Overview page uses, on hover intent —
  // by the time a real click lands, the data's often already back, so the
  // next page renders from cache instead of showing its own loading state.
  const canOpen = guild.manageable && guild.botInstalled;
  const onHoverIntent = canOpen
    ? () =>
        prefetch(
          `overview:${guild.id}`,
          (signal) =>
            fetch(`/api/dashboard/${guild.id}/overview?memberCount=${guild.memberCount}`, { signal }).then((r) => r.json()),
          45_000
        )
    : undefined;

  return (
    <Card
      hover
      onMouseEnter={onHoverIntent}
      className={cn("cv-auto flex h-full flex-col p-5", !guild.manageable && "opacity-65")}
    >
      <div className="flex items-center gap-3">
        <GuildIcon id={guild.id} name={guild.name} icon={guild.icon} size={48} />
        <div className="min-w-0 flex-1">
          <h3 className="truncate font-semibold text-snow">{guild.name}</h3>
          <p className="mt-0.5 text-xs text-muted-foreground">{formatNumber(guild.memberCount)} members</p>
        </div>
      </div>

      <div className="mt-4 flex flex-wrap gap-1.5 border-t border-border pt-4">
        {guild.owner && <Badge variant="secondary">Owner</Badge>}
        {guild.manageable && guild.botInstalled ? (
          <Badge variant="success"><Check className="size-3" /> Installed</Badge>
        ) : guild.manageable ? (
          <Badge variant="outline">Installation needed</Badge>
        ) : (
          <Badge variant="outline">No access</Badge>
        )}
      </div>

      <div className="mt-auto pt-5">
        {!guild.manageable ? (
          <Button variant="secondary" className="w-full" disabled title="You don't have permission to manage this server">
            Can&apos;t manage
          </Button>
        ) : guild.botInstalled ? (
          <Button asChild className="w-full">
            <Link href={`/dashboard/${guild.id}`}>Open workspace <ArrowRight className="size-4" /></Link>
          </Button>
        ) : (
          <Button asChild variant="secondary" className="w-full">
            <a href={inviteUrl} target="_blank" rel="noreferrer">
              <Plus className="size-4" /> Invite {BRAND.shortName}
            </a>
          </Button>
        )}
      </div>
    </Card>
  );
}
