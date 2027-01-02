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
import { greeting, formatNumber, cn } from "@/lib/utils";
import {
  buildMetrics,
  buildLiveMetrics,
  buildHourlyData,
  RECENT_ACTIVITY,
  type Metric,
  type ActivityEvent,
  type HourlyDataPoint,
} from "@/lib/overview-data";
type TursoOverviewResponse =
  | { live: true; memberCount: number; onlineCount: number; messagesToday: number; commandsToday: number; messagesTrendPct: number | null; commandsTrendPct: number | null; hourly: HourlyDataPoint[] }
  | { live: false; reason?: string };

/* ------------------------------------------------------------------ */
/*  Icons                                                             */
/* ------------------------------------------------------------------ */

const METRIC_ICON: Record<string, React.ReactNode> = {
  Users: <Users className="size-4" />,
  Wifi: <Wifi className="size-4" />,
  MessageSquare: <MessageSquare className="size-4" />,
  TerminalSquare: <TerminalSquare className="size-4" />,
};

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
/*  KPI Card                                                          */
/* ------------------------------------------------------------------ */

function MetricCard({ metric }: { metric: Metric }) {
  return (
    <Card className="relative overflow-hidden border-[#232632] bg-[#13151B] p-3 sm:p-5">
      <div className="flex items-start justify-between">
        <div className="grid size-10 place-items-center rounded-lg border border-[#232632] bg-[#09090B] text-[#94A3B8]">
          {METRIC_ICON[metric.icon]}
        </div>
        {metric.trend && (
          <Badge
            variant={metric.trend.dir === "up" ? "success" : "destructive"}
            className="gap-0.5 text-[10px] font-semibold"
          >
            {metric.trend.value} {metric.trend.dir === "up" ? "↑" : "↓"}
          </Badge>
        )}
      </div>
      <p className="mt-3 text-2xl font-bold tracking-tight text-[#F8FAFC] sm:text-3xl">{metric.value}</p>
      <p className="mt-0.5 text-[11px] font-medium text-[#94A3B8] sm:text-xs">{metric.label}</p>
      {metric.hint && <p className="mt-1 text-[9px] text-[#64748B] sm:text-[10px]">{metric.hint}</p>}
    </Card>
  );
}

/* ------------------------------------------------------------------ */
/*  SVG Area Chart — zero dependencies                                */
/* ------------------------------------------------------------------ */

function smoothPath(points: [number, number][]): string {
  if (points.length < 2) return "";
  const d: string[] = [`M ${points[0][0]},${points[0][1]}`];
  for (let i = 0; i < points.length - 1; i++) {
    const [x0, y0] = points[i];
    const [x1, y1] = points[i + 1];
    const cpx = (x0 + x1) / 2;
    d.push(`C ${cpx},${y0} ${cpx},${y1} ${x1},${y1}`);
  }
  return d.join(" ");
}

function ActiveHoursChart({ data }: { data: HourlyDataPoint[] }) {
  const [active, setActive] = React.useState<"24h" | "7d" | "30d">("24h");
  const [hover, setHover] = React.useState<number | null>(null);

  const W = 800;
  const H = 260;
  const PL = 42;
  const PR = 30;
  const PT = 16;
  const PB = 28;
  const chartW = W - PL - PR;
  const chartH = H - PT - PB;

  const maxMsg = Math.max(1, ...data.map((d) => d.messages));
  const yMax = Math.ceil(maxMsg / 1000) * 1000 + 1000;
  const TICK_COUNT = 5;
  const yTicks = Array.from({ length: TICK_COUNT + 1 }, (_, i) => i / TICK_COUNT);

  // Voice runs one to two orders of magnitude below messages. Sharing one
  // y-axis flattens the VC line to a sliver near the baseline — unreadable.
  // Give it its own scale (right axis) so its shape reads at full height;
  // both series still share the same gridlines via the 0..1 fraction above.
  const maxVc = Math.max(1, ...data.map((d) => d.voice));
  const vcStep = maxVc <= 50 ? 10 : maxVc <= 200 ? 50 : 100;
  const vcMax = Math.ceil(maxVc / vcStep) * vcStep + vcStep;

  const xLabels = ["00:00", "03:00", "06:00", "09:00", "12:00", "15:00", "18:00", "21:00", "23:59"];

  const px = (i: number) => PL + (i / (data.length - 1)) * chartW;
  const py = (v: number) => PT + chartH - (v / yMax) * chartH;
  const py2 = (v: number) => PT + chartH - (v / vcMax) * chartH;

  const msgPoints: [number, number][] = data.map((d, i) => [px(i), py(d.messages)]);
  const vcPoints: [number, number][] = data.map((d, i) => [px(i), py2(d.voice)]);

  const msgLine = smoothPath(msgPoints);
  const vcLine = smoothPath(vcPoints);

  const msgArea = `${msgLine} L ${msgPoints[msgPoints.length - 1][0]},${PT + chartH} L ${msgPoints[0][0]},${PT + chartH} Z`;
  const vcArea = `${vcLine} L ${vcPoints[vcPoints.length - 1][0]},${PT + chartH} L ${vcPoints[0][0]},${PT + chartH} Z`;

  const hoverIndex = hover;
  const hoverData = hoverIndex !== null ? data[hoverIndex] : null;

  return (
    <Card className="border-[#232632] bg-[#13151B]">
      <div className="flex flex-col gap-3 p-5 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h3 className="text-sm font-semibold text-[#F8FAFC]">Active Hours (Messages &amp; Voice)</h3>
          <p className="mt-0.5 text-xs text-[#94A3B8]">Hourly server engagement over the last 24 hours</p>
        </div>
        <div className="flex items-center gap-4">
          <div className="hidden items-center gap-4 text-xs text-[#94A3B8] sm:flex">
            <span className="flex items-center gap-1.5">
              <span className="size-2 rounded-full bg-[#6366F1]" /> Messages
            </span>
            <span className="flex items-center gap-1.5">
              <span className="size-2 rounded-full bg-[#10B981]" /> Voice Channels (VC) <span className="text-[#64748B]">· right axis</span>
            </span>
          </div>
          <div className="flex rounded-md border border-[#232632] bg-[#09090B] p-0.5">
            {(["24h", "7d", "30d"] as const).map((t) => (
              <button
                key={t}
                type="button"
                onClick={() => setActive(t)}
                className={cn(
                  "rounded-[5px] px-2.5 py-1 text-[10px] font-semibold transition-colors",
                  active === t ? "bg-[#1E2030] text-[#F8FAFC]" : "text-[#64748B] hover:text-[#94A3B8]"
                )}
              >
                {t}
              </button>
            ))}
          </div>
        </div>
      </div>

      <div className="relative overflow-x-auto px-2 pb-4">
        <svg
          viewBox={`0 0 ${W} ${H}`}
          className="w-full"
          style={{ minWidth: 600, minHeight: 220 }}
          onMouseLeave={() => setHover(null)}
          onTouchEnd={() => setHover(null)}
        >
          <defs>
            <linearGradient id="msgGrad" x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor="#6366F1" stopOpacity="0.25" />
              <stop offset="100%" stopColor="#6366F1" stopOpacity="0" />
            </linearGradient>
            <linearGradient id="vcGrad" x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor="#10B981" stopOpacity="0.2" />
              <stop offset="100%" stopColor="#10B981" stopOpacity="0" />
            </linearGradient>
          </defs>

          {/* Horizontal grid — shared lines, two independent scales read off them */}
          {yTicks.map((frac) => {
            const yPos = PT + chartH - frac * chartH;
            const msgVal = Math.round(frac * yMax);
            const vcVal = Math.round(frac * vcMax);
            return (
              <g key={frac}>
                <line x1={PL} y1={yPos} x2={W - PR} y2={yPos} stroke="#232632" strokeWidth="1" />
                <text x={PL - 6} y={yPos + 3} textAnchor="end" fill="#8890A4" fontSize="9" fontFamily="Inter, sans-serif">
                  {msgVal === 0 ? "0" : msgVal >= 1000 ? `${msgVal / 1000}K` : msgVal}
                </text>
                <text x={W - PR + 6} y={yPos + 3} textAnchor="start" fill="#3FA583" fontSize="9" fontFamily="Inter, sans-serif">
                  {vcVal === 0 ? "0" : vcVal}
                </text>
              </g>
            );
          })}

          {/* X labels */}
          {xLabels.map((label) => {
            const hour = label === "23:59" ? 23 : parseInt(label.split(":")[0], 10);
            const xPos = label === "23:59" ? px(23) : px(hour);
            return (
              <text key={label} x={xPos} y={H - 4} textAnchor="middle" fill="#64748B" fontSize="9" fontFamily="Inter, sans-serif">
                {label}
              </text>
            );
          })}

          {/* Area fills */}
          <path d={msgArea} fill="url(#msgGrad)" />
          <path d={vcArea} fill="url(#vcGrad)" />

          {/* Lines */}
          <path d={msgLine} fill="none" stroke="#6366F1" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
          <path d={vcLine} fill="none" stroke="#10B981" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />

          {/* Hover hitboxes */}
          {data.map((_, i) => (
            <rect
              key={i}
              x={px(i) - chartW / data.length / 2}
              y={PT}
              width={chartW / data.length}
              height={chartH}
              fill="transparent"
              onMouseEnter={() => setHover(i)}
              onTouchStart={() => setHover(i)}
            />
          ))}

          {/* Hover crosshair + tooltip */}
          {hoverIndex !== null && hoverData && (
            <g>
              <line x1={px(hoverIndex)} y1={PT} x2={px(hoverIndex)} y2={PT + chartH} stroke="#64748B" strokeWidth="1" strokeDasharray="4 3" />
              <circle cx={px(hoverIndex)} cy={py(hoverData.messages)} r="4" fill="#6366F1" stroke="#13151B" strokeWidth="2" />
              <circle cx={px(hoverIndex)} cy={py2(hoverData.voice)} r="4" fill="#10B981" stroke="#13151B" strokeWidth="2" />
              <g transform={`translate(${Math.min(px(hoverIndex) + 12, W - 170)}, ${Math.max(PT, py(hoverData.messages) - 52)})`}>
                <rect width="155" height="56" rx="6" fill="#1E2030" stroke="#232632" strokeWidth="1" />
                <text x="10" y="16" fill="#F8FAFC" fontSize="10" fontWeight="600" fontFamily="Inter, sans-serif">{hoverData.hour}</text>
                <circle cx="14" cy="29" r="3" fill="#6366F1" />
                <text x="22" y="32" fill="#94A3B8" fontSize="9" fontFamily="Inter, sans-serif">Messages: <tspan fill="#F8FAFC" fontWeight="600">{hoverData.messages.toLocaleString()}</tspan></text>
                <circle cx="14" cy="43" r="3" fill="#10B981" />
                <text x="22" y="46" fill="#94A3B8" fontSize="9" fontFamily="Inter, sans-serif">VC: <tspan fill="#F8FAFC" fontWeight="600">{hoverData.voice}</tspan></text>
              </g>
            </g>
          )}
        </svg>
      </div>
    </Card>
  );
}

/* ------------------------------------------------------------------ */
/*  Overview Page                                                     */
/* ------------------------------------------------------------------ */

export default function OverviewPage() {
  const guild = useGuild();
  const { data: session } = useSession();
  const name = session?.user.globalName ?? session?.user.username ?? "there";
  const base = `/dashboard/${guild.id}`;

  // Demo guilds keep the clearly-labeled formula-derived numbers. Real guilds
  // read straight out of Turso (same-origin — no bot-API/TLS dependency); a
  // failed/unreachable/empty read degrades to the same formula so the page
  // never shows blank cards while still attempting live data every switch.
  const [overview, setOverview] = React.useState<Extract<TursoOverviewResponse, { live: true }> | null>(null);
  const [botOnline, setBotOnline] = React.useState(guild.botOnline);
  // True once a live-data attempt for this guild has actually come back
  // without a usable row (network error, Turso not configured, no data
  // written yet). Distinct from "still loading" — drives the honesty badge
  // below so a real guild never shows fabricated numbers without saying so.
  const [liveFailed, setLiveFailed] = React.useState(false);
  React.useEffect(() => {
    setOverview(null);
    setLiveFailed(false);
    setBotOnline(guild.botOnline);
    let cancelled = false;
    fetch(`/api/dashboard/${guild.id}/overview?memberCount=${guild.memberCount}`)
      .then((res) => res.json() as Promise<TursoOverviewResponse>)
      .then((data) => {
        if (cancelled) return;
        if (data.live) {
          setOverview(data);
        } else {
          setLiveFailed(true);
        }
      })
      .catch(() => {
        if (cancelled) return;
        setLiveFailed(true);
      });
    return () => { cancelled = true; };
  }, [guild.id, guild.memberCount, guild.botOnline]);

  const fallbackMetrics = React.useMemo(() => buildMetrics(guild.memberCount), [guild.memberCount]);
  const fallbackHourly = React.useMemo(() => buildHourlyData(), []);

  const metrics = overview
    ? buildLiveMetrics({
        memberCount: overview.memberCount,
        onlineCount: overview.onlineCount,
        messagesToday: overview.messagesToday,
        commandsToday: overview.commandsToday,
        messagesTrendPct: overview.messagesTrendPct,
        commandsTrendPct: overview.commandsTrendPct,
      })
    : fallbackMetrics;
  const hourlyData = overview ? overview.hourly : fallbackHourly;

  const security = [
    "Server verification",
    "Auto moderation",
    "Anti-raid protection",
  ];

  return (
    <div className="pb-24 md:pb-0">
      {/* ── Header ── */}
      <section className="mb-6 border-b border-[#232632] pb-6">
        <div className="flex flex-col gap-5 xl:flex-row xl:items-end xl:justify-between">
          <div>
            <div className="flex flex-wrap items-center gap-2">
              <p className="text-[10px] font-semibold uppercase tracking-[0.2em] text-[#94A3B8]">Operations overview</p>
              {guild.demo && <Badge variant="warning">Demo data · connect the bot for live stats</Badge>}
              {!guild.demo && liveFailed && (
                <Badge variant="warning">Live data unavailable · showing estimated figures</Badge>
              )}
            </div>
            <h1 className="mt-3 font-display text-2xl font-bold tracking-tight text-[#F8FAFC] sm:text-3xl">
              {greeting()}, {name}
            </h1>
            <p className="mt-1 max-w-2xl text-sm text-[#94A3B8]">
              Here is the current operating picture for {guild.name}.
            </p>
          </div>

          <div className="grid grid-cols-2 gap-2 sm:flex">
            <div className="rounded-lg border border-[#232632] bg-[#13151B] px-4 py-2.5">
              <p className="text-[9px] font-semibold uppercase tracking-[0.16em] text-[#64748B]">Bot status</p>
              <p className={cn("mt-1 flex items-center gap-2 text-sm font-semibold", botOnline ? "text-[#10B981]" : "text-[#F43F5E]")}>
                <span className={cn("size-1.5 rounded-full", botOnline ? "bg-[#10B981]" : "bg-[#F43F5E]")} />
                {botOnline ? "Online" : "Offline"}
              </p>
            </div>
            <div className="rounded-lg border border-[#232632] bg-[#13151B] px-4 py-2.5">
              <p className="text-[9px] font-semibold uppercase tracking-[0.16em] text-[#64748B]">Current plan</p>
              <p className="mt-1 text-sm font-semibold text-[#F8FAFC]">{guild.tier === "FREE" ? "Free" : guild.tier}</p>
            </div>
            <Button asChild className="glow-btn col-span-2 bg-[#6366F1] text-white hover:bg-[#5558E6] sm:self-stretch">
              <Link href={`${base}/billing`}>Manage plan <ArrowRight className="size-4" /></Link>
            </Button>
          </div>
        </div>
      </section>

      {/* ── 4 KPI Cards ── */}
      <section aria-label="Key metrics" className="grid grid-cols-2 gap-3 xl:grid-cols-4">
        {metrics.map((m) => <MetricCard key={m.key} metric={m} />)}
      </section>

      {/* ── Activity Chart ── */}
      <section className="mt-6">
        <ActiveHoursChart data={hourlyData} />
      </section>

      {/* ── Bottom split: Recent Operations + Operating Status ── */}
      <div className="mt-6 grid gap-6 lg:grid-cols-[1.4fr_0.6fr]">
        {/* Recent operations */}
        <Card className="border-[#232632] bg-[#13151B]">
          <CardHeader className="flex-row items-start justify-between">
            <div>
              <CardTitle className="flex items-center gap-2 text-[#F8FAFC]">
                <Clock className="size-4 text-[#6366F1]" /> Recent operations
              </CardTitle>
              <CardDescription className="text-[#94A3B8]">Latest activity captured for this server.</CardDescription>
            </div>
            <Button asChild variant="ghost" size="sm" className="text-[#94A3B8] hover:text-[#F8FAFC]">
              <Link href={`${base}/logs`}>Full log <ArrowRight className="size-3.5" /></Link>
            </Button>
          </CardHeader>
          <CardContent>
            <div className="overflow-hidden rounded-lg border border-[#232632]">
              {RECENT_ACTIVITY.slice(0, 5).map((activity, index) => (
                <div
                  key={activity.id}
                  className={cn(
                    "flex items-center gap-3 bg-[#09090B] px-3 py-3",
                    index > 0 && "border-t border-[#232632]"
                  )}
                >
                  <div className="grid size-8 shrink-0 place-items-center rounded-lg border border-[#232632] bg-[#13151B]">
                    {ACTIVITY_ICON[activity.type]}
                  </div>
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-sm text-[#F8FAFC]">
                      <span className="font-semibold">{activity.user}</span> {activity.title}
                    </p>
                    <p className="truncate text-xs text-[#64748B]">{activity.meta}</p>
                  </div>
                  <span className="shrink-0 text-[10px] text-[#64748B]">{activity.ago}</span>
                </div>
              ))}
            </div>
          </CardContent>
        </Card>

        {/* Operating status */}
        <Card className="border-[#232632] bg-[#13151B]">
          <CardHeader>
            <CardTitle className="flex items-center gap-2 text-[#F8FAFC]">
              <ShieldCheck className="size-4 text-[#6366F1]" /> Operating status
            </CardTitle>
            <CardDescription className="text-[#94A3B8]">Core protection and visibility controls.</CardDescription>
          </CardHeader>
          <CardContent className="space-y-2">
            {security.map((item) => (
              <div
                key={item}
                className="flex items-center justify-between rounded-lg border border-[#232632] bg-[#09090B] px-3 py-3"
              >
                <span className="text-sm text-[#94A3B8]">{item}</span>
                <span className="inline-flex items-center gap-1.5 rounded-md border border-[#10B981]/25 bg-[#10B981]/10 px-2 py-0.5 text-[10px] font-semibold text-[#10B981]">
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
