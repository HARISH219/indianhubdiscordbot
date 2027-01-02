"use client";

import * as React from "react";
import { motion } from "framer-motion";
import {
  BarChart3, Users, Wifi, MessageSquare, TerminalSquare,
  TrendingUp, Trophy, Clock,
} from "lucide-react";
import { ModuleGate } from "@/components/dashboard/module-gate";
import { PageHeader } from "@/components/dashboard/page-header";
import { useGuild } from "@/components/dashboard/guild-context";
import { ActivityChart } from "@/components/dashboard/activity-chart";
import { Card, CardHeader, CardTitle, CardContent, CardDescription } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { buildMetrics, buildLiveMetrics, type Metric, type HourlyDataPoint } from "@/lib/overview-data";
import { formatNumber } from "@/lib/utils";
import { useSwrLite } from "@/lib/swr-lite";

const ICON: Record<string, React.ReactNode> = {
  Users: <Users />, Wifi: <Wifi />, MessageSquare: <MessageSquare />,
  TerminalSquare: <TerminalSquare />,
};

interface TopMember {
  userId: string;
  username: string;
  avatarUrl: string | null;
  messageCount: number;
  vcSeconds: number;
}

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
      topMembers: TopMember[];
    }
  | { live: false; reason?: string };

/** "2h 18m" / "9m" — zero-padding and seconds are noise at this scale. */
function formatVcSeconds(totalSeconds: number): string {
  const s = Math.max(0, Math.floor(totalSeconds));
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  return h === 0 ? `${m}m` : `${h}h ${m}m`;
}

function MetricCard({ m, delay }: { m: Metric; delay: number }) {
  return (
    <motion.div initial={{ opacity: 0, y: 12 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.3, delay }}>
      <Card hover className="h-full p-4">
        <div className="flex items-start justify-between">
          <div className={`grid size-9 place-items-center rounded-xl border border-white/[0.06] bg-white/[0.03] [&_svg]:size-4 ${m.tint}`}>{ICON[m.icon]}</div>
          {m.trend && <span className={`text-[11px] font-semibold ${m.trend.dir === "up" ? "text-success" : "text-destructive"}`}>{m.trend.dir === "up" ? "▲" : "▼"} {m.trend.value}</span>}
        </div>
        <p className="mt-3 text-2xl font-bold text-snow">{m.value}</p>
        <p className="text-xs text-frost">{m.label}</p>
      </Card>
    </motion.div>
  );
}

function Inner() {
  const guild = useGuild();

  // Same Turso-backed route the Overview page uses — one source of truth,
  // no second fake dataset to drift out of sync with it.
  const overviewKey = `overview:${guild.id}`;
  const { data: overviewResponse, loading } = useSwrLite<TursoOverviewResponse>(
    overviewKey,
    (signal) =>
      fetch(`/api/dashboard/${guild.id}/overview?memberCount=${guild.memberCount}`, { signal }).then(
        (res) => res.json() as Promise<TursoOverviewResponse>
      ),
    { staleTime: 45_000 }
  );
  const overview = overviewResponse?.live ? overviewResponse : null;
  const liveFailed = overviewResponse ? !overviewResponse.live : false;

  const metrics = overview
    ? buildLiveMetrics({
        memberCount: overview.memberCount,
        onlineCount: overview.onlineCount,
        messagesToday: overview.messagesToday,
        commandsToday: overview.commandsToday,
        messagesTrendPct: overview.messagesTrendPct,
        commandsTrendPct: overview.commandsTrendPct,
      })
    : buildMetrics(guild.memberCount).slice(0, 4);

  const hourly = overview?.hourly ?? [];
  const messagesSeries = hourly.map((h) => h.messages);
  const commandsSeries = hourly.map((h) => h.commands);
  const topMembers = overview?.topMembers ?? [];
  const maxMessages = Math.max(...topMembers.map((m) => m.messageCount), 1);

  return (
    <div className="mx-auto max-w-6xl pb-24 sm:pb-0">
      <PageHeader
        title="Analytics"
        description="Message, member, and activity trends for your server."
        icon={<BarChart3 className="size-5" />}
      />
      {guild.demo && <Badge variant="warning" className="mb-4">Demo data — connect the bot for live analytics</Badge>}
      {!guild.demo && liveFailed && (
        <Badge variant="warning" className="mb-4">Live data unreachable — showing estimated figures</Badge>
      )}

      <div className="mb-6 grid grid-cols-2 gap-3 sm:gap-4 lg:grid-cols-4">
        {metrics.map((m, i) => <MetricCard key={m.key} m={m} delay={i * 0.04} />)}
      </div>

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
        <Card>
          <CardHeader className="flex-row items-center justify-between">
            <div>
              <CardTitle className="flex items-center gap-2"><TrendingUp className="size-4 text-arctic" /> Messages</CardTitle>
              <CardDescription>Today, by hour (UTC)</CardDescription>
            </div>
          </CardHeader>
          <CardContent>
            {overview ? <ActivityChart data={messagesSeries} /> : (
              <p className="py-8 text-center text-sm text-muted-foreground">
                {loading ? "Loading…" : "No live data yet — the bot hasn't written a row for today."}
              </p>
            )}
          </CardContent>
        </Card>

        <Card>
          <CardHeader className="flex-row items-center justify-between">
            <div>
              <CardTitle className="flex items-center gap-2"><TerminalSquare className="size-4 text-arctic" /> Commands</CardTitle>
              <CardDescription>Today, by hour (UTC)</CardDescription>
            </div>
          </CardHeader>
          <CardContent>
            {overview ? <ActivityChart data={commandsSeries} /> : (
              <p className="py-8 text-center text-sm text-muted-foreground">
                {loading ? "Loading…" : "No live data yet — the bot hasn't written a row for today."}
              </p>
            )}
          </CardContent>
        </Card>
      </div>

      <div className="mt-6">
        <Card>
          <CardHeader><CardTitle className="flex items-center gap-2"><Trophy className="size-4 text-arctic" /> Top Members — all-time</CardTitle></CardHeader>
          <CardContent className="space-y-1">
            {topMembers.length === 0 ? (
              <p className="py-4 text-center text-sm text-muted-foreground">
                {loading
                  ? "Loading…"
                  : "No leaderboard activity recorded yet for this server."}
              </p>
            ) : (
              topMembers.map((m, i) => (
                <div key={m.userId} className="flex items-center gap-3 rounded-xl px-2 py-2 hover:bg-white/[0.03]">
                  <span className="w-4 text-center text-xs font-semibold text-muted-foreground">{i + 1}</span>
                  {m.avatarUrl ? (
                    // eslint-disable-next-line @next/next/no-img-element
                    <img src={m.avatarUrl} alt="" className="size-8 rounded-full" />
                  ) : (
                    <div className="grid size-8 place-items-center rounded-full bg-arctic/15 text-xs font-bold text-arctic">
                      {m.username.slice(0, 1).toUpperCase()}
                    </div>
                  )}
                  <div className="min-w-0 flex-1">
                    <div className="flex justify-between text-sm">
                      <span className="truncate text-frost">{m.username}</span>
                      <span className="text-snow">{formatNumber(m.messageCount)} msgs</span>
                    </div>
                    <div className="mt-1 h-1.5 overflow-hidden rounded-full bg-white/[0.06]">
                      <div className="h-full rounded-full bg-arctic" style={{ width: `${(m.messageCount / maxMessages) * 100}%` }} />
                    </div>
                  </div>
                  <span className="flex shrink-0 items-center gap-1 text-xs text-muted-foreground">
                    <Clock className="size-3" /> {formatVcSeconds(m.vcSeconds)}
                  </span>
                </div>
              ))
            )}
          </CardContent>
        </Card>
      </div>
    </div>
  );
}

export default function Page() {
  return <ModuleGate moduleKey="analytics"><Inner /></ModuleGate>;
}
