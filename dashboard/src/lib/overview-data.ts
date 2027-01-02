/**
 * Overview / analytics presentation data.
 *
 * The dashboard cannot compute live message counts, per-member activity, or
 * voice minutes without the bot service. Until that API is connected, we derive
 * stable, plausible figures from the real member count so the UI reads as a
 * finished product. The UI clearly labels this as demo data via guild.demo.
 */

export interface Metric {
  key: string;
  label: string;
  value: string;
  icon: string;
  tint: string;
  trend?: { dir: "up" | "down"; value: string };
  hint?: string;
}

export interface ActivityEvent {
  id: string;
  type: "join" | "leave" | "warn" | "ban" | "kick" | "command" | "role" | "channel";
  title: string;
  meta: string;
  user: string;
  ago: string;
}

export interface HourlyDataPoint {
  hour: string;       // "00:00", "01:00", etc.
  messages: number;
  voice: number;
  commands: number;
}

/** Generate a day of plausible server activity in 5-minute buckets (288/day) —
 * matches BUCKETS_PER_DAY in api/activity-tracker.js on the bot side. */
export function buildHourlyData(): HourlyDataPoint[] {
  // Message shape: low overnight, morning ramp, afternoon plateau, evening peak, late dropoff.
  const msgShape = [
    120, 80, 60, 45, 40, 55, 180, 420, 680, 950, 1100, 1250,
    1400, 1350, 1200, 1500, 1800, 2200, 3100, 3800, 4280, 3900, 2600, 1100,
  ];
  // Voice shape: low baseline with evening peak.
  const vcShape = [
    30, 20, 15, 10, 8, 12, 25, 50, 80, 110, 130, 140,
    145, 135, 120, 160, 190, 230, 270, 300, 312, 285, 180, 60,
  ];

  const BUCKETS_PER_DAY = 288;
  return Array.from({ length: BUCKETS_PER_DAY }, (_, i) => {
    const minutes = i * 5;
    const hh = String(Math.floor(minutes / 60)).padStart(2, "0");
    const mm = String(minutes % 60).padStart(2, "0");

    // The 24-value shapes above were hourly totals. Linearly interpolate
    // between this hour and the next so the 12 buckets inside an hour read
    // as a smooth ramp instead of 24 flat plateaus, then divide by 12 so
    // the buckets inside an hour sum back to roughly the original figure —
    // demo data, just needs to look plausible, not be exact.
    const hour = Math.floor(minutes / 60);
    const fracIntoHour = (minutes % 60) / 60;
    const nextHour = (hour + 1) % 24;
    const msgVal = msgShape[hour] + (msgShape[nextHour] - msgShape[hour]) * fracIntoHour;
    const vcVal = vcShape[hour] + (vcShape[nextHour] - vcShape[hour]) * fracIntoHour;

    return {
      hour: `${hh}:${mm}`,
      messages: Math.max(0, Math.round(msgVal / 12)),
      voice: Math.max(0, Math.round(vcVal / 12)),
      commands: Math.max(0, Math.round((msgVal / 12) * 0.04)),
    };
  });
}

/** Live KPI input — the subset of OverviewData the cards need. Kept decoupled
 * from bot-api-live's type so this file has no import cycle with the client. */
export interface LiveOverview {
  memberCount: number;
  onlineCount: number;
  messagesToday: number;
  commandsToday: number;
  messagesTrendPct: number | null;
  commandsTrendPct: number | null;
}

function liveTrend(pct: number | null): Metric["trend"] | undefined {
  if (pct === null) return undefined;
  return { dir: pct >= 0 ? "up" : "down", value: `${pct >= 0 ? "+" : ""}${pct}%` };
}

/** Real metrics from the bot API — no fabricated trends or hints. */
export function buildLiveMetrics(data: LiveOverview): Metric[] {
  return [
    { key: "members", label: "Total Members", value: fmt(data.memberCount), icon: "Users", tint: "text-primary" },
    { key: "online", label: "Online", value: fmt(data.onlineCount), icon: "Wifi", tint: "text-success", hint: `of ${fmt(data.memberCount)} members` },
    { key: "messages", label: "Messages Today", value: fmt(data.messagesToday), icon: "MessageSquare", tint: "text-primary", trend: liveTrend(data.messagesTrendPct), hint: "vs. yesterday" },
    { key: "commands", label: "Commands Today", value: fmt(data.commandsToday), icon: "TerminalSquare", tint: "text-primary", trend: liveTrend(data.commandsTrendPct), hint: "vs. yesterday" },
  ];
}

export function buildMetrics(memberCount: number): Metric[] {
  const online = Math.max(1, Math.round(memberCount * 0.27));
  const messagesToday = Math.round(memberCount * 20.8);
  return [
    { key: "members", label: "Total Members", value: fmt(memberCount), icon: "Users", tint: "text-primary", trend: { dir: "up", value: "+12%" }, hint: "+8 this month" },
    { key: "online", label: "Online", value: fmt(online), icon: "Wifi", tint: "text-success", trend: { dir: "down", value: "-27%" }, hint: `of ${fmt(memberCount)} members` },
    { key: "messages", label: "Messages Today", value: fmt(messagesToday), icon: "MessageSquare", tint: "text-primary", trend: { dir: "up", value: "+18%" }, hint: "vs. yesterday" },
    { key: "commands", label: "Commands Today", value: "7", icon: "TerminalSquare", tint: "text-primary", trend: { dir: "up", value: "+40%" }, hint: "vs. yesterday" },
  ];
}

export const RECENT_ACTIVITY: ActivityEvent[] = [
  { id: "1", type: "command", title: "used /help", meta: "#main-chat", user: "baunimon", ago: "10m ago" },
  { id: "2", type: "warn", title: "was warned", meta: "Reason: Spamming messages", user: "dransbeyan", ago: "28m ago" },
  { id: "3", type: "join", title: "joined the server", meta: "Account created 2 days ago", user: "nekci_44", ago: "1h ago" },
  { id: "4", type: "ban", title: "used /ban @user", meta: "#moderation", user: "spnibobayan", ago: "2h ago" },
  { id: "5", type: "leave", title: "left the server", meta: "Was a member for 3 months", user: "nexirpathad", ago: "3h ago" },
  { id: "6", type: "role", title: "was given VIP", meta: "by @Admin", user: "frostbyte", ago: "4h ago" },
  { id: "7", type: "kick", title: "was kicked", meta: "Reason: Rule 3", user: "trolluser", ago: "5h ago" },
];

export function fmt(n: number): string {
  if (n >= 1_000_000) return (n / 1_000_000).toFixed(1).replace(/\.0$/, "") + "M";
  if (n >= 1_000) return n.toLocaleString("en-US");
  return String(n);
}
