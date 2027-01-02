"use client";

import * as React from "react";
import Link from "next/link";
import {
  AlertTriangle,
  ArrowRight,
  Ban,
  Check,
  Clock,
  Gavel,
  MessageSquare,
  RefreshCw,
  ShieldCheck,
  Tag,
  TerminalSquare,
  UserMinus,
  UserPlus,
  Users,
  Wifi,
} from "lucide-react";
import { useSession } from "next-auth/react";
import { useGuild } from "@/components/dashboard/guild-context";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { greeting, cn } from "@/lib/utils";
import { useSwrLite } from "@/lib/swr-lite";
import { RECENT_ACTIVITY, buildHourlyData, type ActivityEvent, type HourlyDataPoint } from "@/lib/overview-data";
import { KpiSparklineCard } from "@/components/dashboard/overview/kpi-sparkline-card";
import { ActiveHoursChart } from "@/components/dashboard/overview/active-hours-chart";
import { downsampleSeries } from "@/lib/chart-math";

type TursoOverviewResponse =
  | {
      live: true;
      memberCount: number;
      onlineCount: number;
      messagesToday: number;
      commandsToday: number;
      messagesTrendPct: number | null;
      commandsTrendPct: number | null;
      hourly: HourlyDataPoint[];
    }
  | { live: false; reason?: string };

const ACTIVITY_ICON: Record<ActivityEvent["type"], React.ReactNode> = {
  join: <UserPlus className="size-4 text-success" />,
  leave: <UserMinus className="size-4 text-muted-foreground" />,
  warn: <AlertTriangle className="size-4 text-warning" />,
  ban: <Ban className="size-4 text-destructive" />,
  kick: <Gavel className="size-4 text-frost" />,
  command: <TerminalSquare className="size-4 text-frost" />,
  role: <Tag className="size-4 text-frost" />,
  channel: <MessageSquare className="size-4 text-frost" />,
};

/* ------------------------------------------------------------------ */
/*  Overview Page                                                     */
/* ------------------------------------------------------------------ */

export default function OverviewPage() {
  const guild = useGuild();
  const { data: session } = useSession();
  const name = session?.user.globalName ?? session?.user.username ?? "there";
  const base = `/dashboard/${guild.id}`;

  // Demo guilds keep the clearly-labeled formula-derived numbers. Real guilds
  // read straight out of Turso (same-origin — no bot-API/TLS dependency).
  //
  // useSwrLite renders whatever's already cached for this guild instantly
  // (no blank flash when you switch back to a server you've already opened
  // this session) while revalidating in the background; it also cancels a
  // slow/stale request if you switch guilds again before it resolves, and
  // de-dupes against the same prefetch the server-picker fires on hover.
  const overviewKey = `overview:${guild.id}`;
  const { data: overviewResponse, loading, refresh: refetch } = useSwrLite<TursoOverviewResponse>(
    overviewKey,
    (signal) =>
      fetch(`/api/dashboard/${guild.id}/overview?memberCount=${guild.memberCount}`, { signal }).then(
        (res) => res.json() as Promise<TursoOverviewResponse>
      ),
    { staleTime: 45_000 }
  );
  const overview = overviewResponse?.live ? overviewResponse : null;
  const liveFailed = overviewResponse ? !overviewResponse.live : false;

  const fallbackHourly = React.useMemo(() => buildHourlyData(), []);
  const hourlyData = overview ? overview.hourly : fallbackHourly;

  // Real numbers where Turso has them; the same pre-existing formula
  // estimate where it doesn't — but never a fabricated trend percentage on
  // top of an estimate. null trendPct renders as a neutral "—" badge.
  const memberCount = overview?.memberCount ?? guild.memberCount;
  const onlineCount = overview?.onlineCount ?? Math.round(guild.memberCount * 0.27);
  const messagesToday = overview?.messagesToday ?? Math.round(guild.memberCount * 20.8);
  const commandsToday = overview?.commandsToday ?? 7;
  const messagesTrendPct = overview?.messagesTrendPct ?? null;
  const commandsTrendPct = overview?.commandsTrendPct ?? null;

  const messagesSeries = React.useMemo(() => downsampleSeries(hourlyData.map((d) => d.messages), 48), [hourlyData]);
  const commandsSeries = React.useMemo(() => downsampleSeries(hourlyData.map((d) => d.commands), 48), [hourlyData]);

  const security = [
    "Server verification",
    "Auto moderation",
    "Anti-raid protection",
  ];

  return (
    <div className="pb-24 md:pb-0">
      {/* ── Header — eyebrow, status pill, greeting, description, refresh. ── */}
      <section className="mb-6 border-b border-border pb-6">
        <div className="flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between">
          <div>
            <div className="flex flex-wrap items-center gap-2">
              <p className="text-[10px] font-semibold uppercase tracking-[0.2em] text-success">Operations overview</p>
              {guild.demo && <Badge variant="warning">Demo data · connect the bot for live stats</Badge>}
              {!guild.demo && liveFailed && (
                <Badge variant="warning">Live API unreachable · showing estimated figures</Badge>
              )}
            </div>
            <h1 className="mt-3 text-2xl font-bold tracking-tight text-snow sm:text-3xl">
              {greeting()}, {name}
            </h1>
            <p className="mt-1 max-w-2xl text-sm text-muted-foreground">
              Here is the current operating picture for {guild.name}.
            </p>
          </div>

          <Button
            variant="outline"
            size="icon"
            onClick={refetch}
            disabled={loading}
            title="Refresh"
            className="shrink-0"
          >
            <RefreshCw className={cn("size-4", loading && "animate-spin")} />
          </Button>
        </div>
      </section>

      {/* ── 4 KPI sparkline cards ── */}
      <section aria-label="Key metrics" className="grid grid-cols-2 gap-3.5 xl:grid-cols-4">
        <KpiSparklineCard
          label="Total Members"
          icon={<Users className="size-3.5" />}
          value={memberCount.toLocaleString()}
          trendPct={null}
          data={null}
          rangeTag="Live"
          subLabel="current count"
        />
        <KpiSparklineCard
          label="Online"
          icon={<Wifi className="size-3.5" />}
          value={onlineCount.toLocaleString()}
          trendPct={null}
          data={null}
          rangeTag="Live"
          subLabel={`of ${memberCount.toLocaleString()} members`}
        />
        <KpiSparklineCard
          label="Messages"
          icon={<MessageSquare className="size-3.5" />}
          value={messagesToday.toLocaleString()}
          trendPct={messagesTrendPct}
          data={messagesSeries}
          rangeTag="24h"
          subLabel="vs. yesterday"
        />
        <KpiSparklineCard
          label="Commands"
          icon={<TerminalSquare className="size-3.5" />}
          value={commandsToday.toLocaleString()}
          trendPct={commandsTrendPct}
          data={commandsSeries}
          rangeTag="24h"
          subLabel="vs. yesterday"
        />
      </section>

      {/* ── Activity Chart ── */}
      <section className="mt-6">
        <ActiveHoursChart
          hourly={overview ? overview.hourly : guild.demo ? fallbackHourly : null}
          messagesTrendPct={messagesTrendPct}
          loading={loading}
          error={!guild.demo && liveFailed && !overview ? "Live hourly data is unreachable right now — retry with Refresh data." : null}
          demo={guild.demo}
          onRefresh={refetch}
        />
      </section>

      {/* ── Bottom split: Recent Operations + Operating Status ── */}
      <div className="mt-6 grid gap-6 lg:grid-cols-[1.4fr_0.6fr]">
        {/* Recent operations */}
        <Card>
          <CardHeader className="flex-row items-start justify-between">
            <div>
              <CardTitle className="flex items-center gap-2">
                <Clock className="size-4 text-muted-foreground" /> Recent operations
              </CardTitle>
              <CardDescription>Latest activity captured for this server.</CardDescription>
            </div>
            <Button asChild variant="ghost" size="sm">
              <Link href={`${base}/logs`}>Full log <ArrowRight className="size-3.5" /></Link>
            </Button>
          </CardHeader>
          <CardContent>
            <div className="overflow-hidden rounded-lg border border-border">
              {RECENT_ACTIVITY.slice(0, 5).map((activity, index) => (
                <div
                  key={activity.id}
                  className={cn(
                    "flex items-center gap-3 bg-background px-3 py-3",
                    index > 0 && "border-t border-border"
                  )}
                >
                  <div className="grid size-8 shrink-0 place-items-center rounded-lg border border-border bg-card">
                    {ACTIVITY_ICON[activity.type]}
                  </div>
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-sm text-snow">
                      <span className="font-semibold">{activity.user}</span> {activity.title}
                    </p>
                    <p className="truncate text-xs text-muted-foreground/70">{activity.meta}</p>
                  </div>
                  <span className="shrink-0 text-[10px] text-muted-foreground/70">{activity.ago}</span>
                </div>
              ))}
            </div>
          </CardContent>
        </Card>

        {/* Operating status */}
        <Card>
          <CardHeader>
            <CardTitle className="flex items-center gap-2">
              <ShieldCheck className="size-4 text-muted-foreground" /> Operating status
            </CardTitle>
            <CardDescription>Core protection and visibility controls.</CardDescription>
          </CardHeader>
          <CardContent className="space-y-2">
            {security.map((item) => (
              <div
                key={item}
                className="flex items-center justify-between rounded-lg border border-border bg-background px-3 py-3"
              >
                <span className="text-sm text-frost">{item}</span>
                <span className="inline-flex items-center gap-1.5 rounded-md border border-success/25 bg-success/10 px-2 py-0.5 text-[10px] font-semibold text-success">
                  <Check className="size-3" /> Active
                </span>
              </div>
            ))}
          </CardContent>
        </Card>
      </div>
    </div>
  );
}
