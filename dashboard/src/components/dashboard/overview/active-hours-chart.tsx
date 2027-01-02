"use client";

import * as React from "react";
import {
  Chart,
  LineController,
  LineElement,
  PointElement,
  LinearScale,
  CategoryScale,
  Filler,
  Tooltip,
  type ChartDataset,
  type Plugin,
} from "chart.js";
import { MessageSquare, Mic, RefreshCw, Waves } from "lucide-react";
import { Card } from "@/components/ui/card";
import { cn } from "@/lib/utils";
import { smoothSeries, computeStats, formatCompact } from "@/lib/chart-math";
import type { HourlyDataPoint } from "@/lib/overview-data";

Chart.register(LineController, LineElement, PointElement, LinearScale, CategoryScale, Filler, Tooltip);

type HourPoint = HourlyDataPoint;
type Range = "3h" | "6h" | "12h" | "24h" | "7d" | "30d";

const REAL_RANGES: { key: Range; label: string; hours: number }[] = [
  { key: "3h", label: "3h", hours: 3 },
  { key: "6h", label: "6h", hours: 6 },
  { key: "12h", label: "12h", hours: 12 },
  { key: "24h", label: "24h", hours: 24 },
];
const UNAVAILABLE_RANGES: { key: Range; label: string }[] = [
  { key: "7d", label: "7d" },
  { key: "30d", label: "1m" },
];
const ALL_RANGES = [...REAL_RANGES.map((r) => ({ key: r.key, label: r.label })), ...UNAVAILABLE_RANGES];

function verticalGradient(ctx: CanvasRenderingContext2D, area: { top: number; bottom: number }, top: string, bottom: string) {
  const gradient = ctx.createLinearGradient(0, area.top, 0, area.bottom);
  gradient.addColorStop(0, top);
  gradient.addColorStop(1, bottom);
  return gradient;
}

type GradientCache = React.MutableRefObject<{ key: string; gradient: CanvasGradient } | null>;

/**
 * Same fix as the KPI sparklines: Chart.js calls a scriptable `backgroundColor`
 * on every animation frame and every hover/tooltip redraw. With `interaction:
 * { mode: "index" }` enabled here, that's a redraw on nearly every pointermove
 * while hovering the chart — which was rebuilding two canvas gradients that
 * often. Cache per dataset, keyed on the chart area's pixel bounds, rebuild
 * only on an actual resize.
 */
function cachedGradient(
  area: { top: number; bottom: number } | undefined,
  ctx: CanvasRenderingContext2D,
  cacheRef: GradientCache,
  top: string,
  bottom: string,
  fallback: string
): CanvasGradient | string {
  if (!area) return fallback;
  const key = `${Math.round(area.top)}:${Math.round(area.bottom)}`;
  const cached = cacheRef.current;
  if (cached && cached.key === key) return cached.gradient;
  const gradient = verticalGradient(ctx, area, top, bottom);
  cacheRef.current = { key, gradient };
  return gradient;
}

/**
 * Where "now" falls inside the hourly array, as an index — proportional to
 * the array's own length rather than a hardcoded bucket size, so this works
 * whether the backend sent 288 five-minute buckets (current format) or a
 * transitional 24-length hourly array (one day, right after this format
 * changed, before the next UTC-midnight rollover rewrites it).
 */
function currentIndexFor(length: number): number {
  const d = new Date();
  const minutesToday = d.getUTCHours() * 60 + d.getUTCMinutes();
  return Math.min(length - 1, Math.floor((minutesToday / 1440) * length));
}

/**
 * Slice the trailing window ending at "now", sized proportionally to the
 * array's length so a `hours`-wide window means the same wall-clock span
 * regardless of bucket size. The backend's array is "today so far"
 * (api/activity-tracker.js, resets at UTC midnight) — not a rolling
 * multi-day window — so this can only ever reach back to 00:00 UTC today,
 * never into yesterday. Buckets not yet reached today are genuinely zero,
 * not missing; that's real, not a gap to paper over.
 */
function sliceWindow(hourly: HourPoint[], hours: number, currentIndex: number) {
  const windowLen = Math.max(1, Math.round((hours / 24) * hourly.length));
  const start = Math.max(0, currentIndex - windowLen + 1);
  const slice = hourly.slice(start, currentIndex + 1);
  const labels = slice.map((h, idx) => (start + idx === currentIndex ? "Now" : h.hour));
  return {
    labels,
    messages: slice.map((h) => h.messages),
    vc: slice.map((h) => h.voice),
  };
}

/**
 * Trend for a sub-day window: compare it against the equal-length window
 * immediately before it, both still within today. Returns null — never a
 * guess — when that prior window doesn't fully exist yet (e.g. "last 12h"
 * requested at 03:00 UTC has nowhere to pull a prior 12h from).
 */
function windowTrend(hourly: HourPoint[], hours: number, currentIndex: number): number | null {
  const windowLen = Math.max(1, Math.round((hours / 24) * hourly.length));
  const start = currentIndex - windowLen + 1;
  if (start - windowLen < 0) return null;
  const sum = (from: number, to: number) => hourly.slice(from, to).reduce((a, h) => a + h.messages, 0);
  const current = sum(start, currentIndex + 1);
  const prev = sum(start - windowLen, start);
  if (prev === 0) return current > 0 ? 100 : 0;
  return Math.round(((current - prev) / prev) * 100);
}

export interface ActiveHoursChartProps {
  /** null while loading or when no live window has loaded yet. */
  hourly: HourlyDataPoint[] | null;
  /** Real "today vs yesterday" trend from the API — used for the 24h window only. */
  messagesTrendPct: number | null;
  loading: boolean;
  error: string | null;
  demo: boolean;
  onRefresh: () => void | Promise<void>;
}

export const ActiveHoursChart = React.memo(function ActiveHoursChart({
  hourly,
  messagesTrendPct,
  loading,
  error,
  demo,
  onRefresh,
}: ActiveHoursChartProps) {
  const canvasRef = React.useRef<HTMLCanvasElement>(null);
  const chartRef = React.useRef<Chart<"line"> | null>(null);
  const msgGradientCache = React.useRef<{ key: string; gradient: CanvasGradient } | null>(null);
  const vcGradientCache = React.useRef<{ key: string; gradient: CanvasGradient } | null>(null);

  const [range, setRange] = React.useState<Range>("6h");
  const [showMessages, setShowMessages] = React.useState(true);
  const [showVc, setShowVc] = React.useState(true);
  const [isSmooth, setIsSmooth] = React.useState(true);
  const [refreshing, setRefreshing] = React.useState(false);
  const [lastUpdated, setLastUpdated] = React.useState<string | null>(null);

  const rangeMeta = REAL_RANGES.find((r) => r.key === range);
  const isUnavailableRange = !rangeMeta;

  const dataset = React.useMemo(() => {
    if (!hourly || !rangeMeta) return null;
    const currentIndex = currentIndexFor(hourly.length);
    const sliced = sliceWindow(hourly, rangeMeta.hours, currentIndex);
    // 5-minute buckets are noisier than the old hourly totals — a wider
    // smoothing radius keeps the curve silky instead of jagged now that
    // there are ~12x as many points per hour of wall time.
    const radius = rangeMeta.hours <= 6 ? 2 : 3;
    const messages = smoothSeries(sliced.messages, radius, 2);
    const vc = smoothSeries(sliced.vc, radius, 2);
    const stats = computeStats(sliced.labels, messages, vc);
    const trend = rangeMeta.hours === 24 ? messagesTrendPct : windowTrend(hourly, rangeMeta.hours, currentIndex);
    return { labels: sliced.labels, messages, vc, trend, ...stats };
  }, [hourly, rangeMeta, messagesTrendPct]);

  // ── Chart lifecycle ──────────────────────────────────────────────────
  React.useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas || !dataset) return;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;

    if (!chartRef.current) {
      chartRef.current = new Chart(ctx, {
        type: "line",
        data: {
          labels: dataset.labels,
          datasets: [
            {
              label: "Messages",
              data: dataset.messages,
              yAxisID: "yMessages",
              borderColor: "#F8FAFC",
              borderWidth: 2,
              fill: true,
              tension: isSmooth ? 0.5 : 0,
              cubicInterpolationMode: isSmooth ? "monotone" : "default",
              borderCapStyle: "round",
              borderJoinStyle: "round",
              pointRadius: 0,
              pointHoverRadius: 5,
              pointHoverBackgroundColor: "#F8FAFC",
              pointHoverBorderColor: "#0B0C0E",
              pointHoverBorderWidth: 1.5,
              backgroundColor: (context) =>
                cachedGradient(context.chart.chartArea, context.chart.ctx, msgGradientCache, "rgba(248,250,252,0.18)", "rgba(248,250,252,0)", "rgba(248,250,252,0.18)"),
            } satisfies ChartDataset<"line">,
            {
              label: "Voice Channels (VC)",
              data: dataset.vc,
              yAxisID: "yVc",
              borderColor: "#10B981",
              borderWidth: 2,
              fill: true,
              tension: isSmooth ? 0.5 : 0,
              cubicInterpolationMode: isSmooth ? "monotone" : "default",
              borderCapStyle: "round",
              borderJoinStyle: "round",
              pointRadius: 0,
              pointHoverRadius: 5,
              pointHoverBackgroundColor: "#10B981",
              pointHoverBorderColor: "#F8FAFC",
              pointHoverBorderWidth: 1.5,
              backgroundColor: (context) =>
                cachedGradient(context.chart.chartArea, context.chart.ctx, vcGradientCache, "rgba(16,185,129,0.20)", "rgba(16,185,129,0)", "rgba(16,185,129,0.16)"),
            } satisfies ChartDataset<"line">,
          ],
        },
        options: {
          responsive: true,
          maintainAspectRatio: false,
          interaction: { mode: "index", intersect: false },
          animation: { duration: 280, easing: "easeOutQuart" },
          plugins: {
            legend: { display: false },
            tooltip: {
              backgroundColor: "#111317",
              borderColor: "#2C3238",
              borderWidth: 1,
              titleColor: "#F8FAFC",
              bodyColor: "#CBD5E1",
              titleFont: { family: "Inter, sans-serif", size: 12, weight: 600 },
              bodyFont: { family: "Inter, sans-serif", size: 12 },
              padding: 12,
              cornerRadius: 8,
              displayColors: true,
              boxPadding: 5,
              callbacks: {
                title: (items) => (items.length ? `${items[0].label} (5-min bucket)` : ""),
                label: (item) =>
                  item.datasetIndex === 0
                    ? ` Messages: ${Number(item.parsed.y).toLocaleString()}`
                    : ` Voice Channels: ${Number(item.parsed.y).toLocaleString()} active`,
              },
            },
          },
          scales: {
            x: {
              border: { display: false },
              grid: { display: false },
              ticks: { color: "#64748B", font: { family: "Inter, sans-serif", size: 11 }, padding: 8, maxRotation: 0, autoSkip: true, autoSkipPadding: 20, maxTicksLimit: 9 },
            },
            yMessages: {
              type: "linear",
              position: "left",
              beginAtZero: true,
              display: showMessages,
              border: { display: false },
              grid: { color: "rgba(255,255,255,0.05)" },
              ticks: { color: "#64748B", font: { family: "Inter, sans-serif", size: 11 }, padding: 8, maxTicksLimit: 6, callback: (v) => formatCompact(Number(v)) },
            },
            yVc: {
              type: "linear",
              position: "right",
              beginAtZero: true,
              display: showVc,
              border: { display: false },
              grid: { display: false },
              ticks: { color: "#64748B", font: { family: "Inter, sans-serif", size: 11 }, padding: 8, maxTicksLimit: 6, callback: (v) => formatCompact(Number(v)) },
            },
          },
        },
        plugins: [crosshairPlugin],
      });
    } else {
      const ch = chartRef.current;
      ch.data.labels = dataset.labels;
      ch.data.datasets[0].data = dataset.messages;
      ch.data.datasets[1].data = dataset.vc;
      // Range switches and background refreshes aren't the initial mount —
      // replaying the entrance animation on every one fights the eye.
      ch.update("none");
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [dataset]);

  // Curve mode + visibility toggles apply to the live instance without a full rebuild.
  React.useEffect(() => {
    const ch = chartRef.current;
    if (!ch) return;
    ch.data.datasets.forEach((ds) => {
      ds.tension = isSmooth ? 0.5 : 0;
      ds.cubicInterpolationMode = isSmooth ? "monotone" : "default";
    });
    ch.setDatasetVisibility(0, showMessages);
    ch.setDatasetVisibility(1, showVc);
    if (ch.options.scales?.yMessages) ch.options.scales.yMessages.display = showMessages;
    if (ch.options.scales?.yVc) ch.options.scales.yVc.display = showVc;
    ch.update();
  }, [isSmooth, showMessages, showVc]);

  React.useEffect(() => {
    return () => {
      chartRef.current?.destroy();
      chartRef.current = null;
    };
  }, []);

  React.useEffect(() => {
    setLastUpdated(new Date().toLocaleTimeString([], { hour: "2-digit", minute: "2-digit", second: "2-digit" }));
  }, [hourly]);

  const handleRefresh = async () => {
    setRefreshing(true);
    try {
      await onRefresh();
    } finally {
      setTimeout(() => setRefreshing(false), 550);
    }
  };

  return (
    <Card className="overflow-hidden border-[#1E2226] bg-[#0B0C0E]/95">
      {/* Header */}
      <div className="flex flex-col gap-4 border-b border-[#1E2226]/80 px-5 pb-4 pt-5 sm:px-6 lg:flex-row lg:items-center lg:justify-between">
        <div>
          <div className="mb-1 text-[10px] font-semibold uppercase tracking-[0.12em] text-[#10B981]">Server Engagement</div>
          <h3 className="text-[17px] font-semibold tracking-[-0.02em] text-[#F8FAFC] sm:text-[18px]">Active Hours (Messages &amp; Voice)</h3>
          <p className="mt-0.5 text-xs text-[#94A3B8]">
            {demo
              ? "Demo data — connect the bot for live hourly counts."
              : isUnavailableRange
                ? "Daily/weekly history isn't tracked yet — showing the last available hourly window below."
                : "Real 5-minute buckets for today, ending now (UTC)."}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5 sm:gap-3">
          <button
            type="button"
            onClick={() => setShowMessages((v) => !v)}
            aria-pressed={showMessages}
            className={cn(
              "inline-flex items-center gap-2 rounded-lg border border-[#1E2226] bg-[#111317] px-3 py-1.5 text-[11px] font-medium text-[#E2E8F0] transition-all hover:border-[#2C3238]",
              !showMessages && "opacity-40 line-through"
            )}
          >
            <span className="size-2 rounded-full bg-[#F8FAFC]" /> Messages
          </button>
          <button
            type="button"
            onClick={() => setShowVc((v) => !v)}
            aria-pressed={showVc}
            className={cn(
              "inline-flex items-center gap-2 rounded-lg border border-[#1E2226] bg-[#111317] px-3 py-1.5 text-[11px] font-medium text-[#E2E8F0] transition-all hover:border-[#2C3238]",
              !showVc && "opacity-40 line-through"
            )}
          >
            <span className="size-2 rounded-full bg-[#10B981]" /> Voice (VC)
          </button>
          <button
            type="button"
            onClick={() => setIsSmooth((v) => !v)}
            title="Toggle smooth bezier curve vs straight segments"
            className="inline-flex items-center gap-1.5 rounded-lg border border-[#1E2226] bg-[#08090B] px-3 py-1.5 text-[11px] font-medium text-[#94A3B8] transition-colors hover:border-[#2C3238] hover:text-[#F8FAFC]"
          >
            <Waves className="size-3.5" /> {isSmooth ? "Smooth" : "Linear"}
          </button>

          {/* Segmented range control */}
          <div className="relative grid w-full min-w-[234px] max-w-[264px] grid-cols-6 rounded-[9px] border border-[#1E2226] bg-[#08090B] p-[3px]">
            <div
              className="pointer-events-none absolute bottom-[3px] left-[3px] top-[3px] rounded-[6px] border border-white/[0.08] bg-[#171A20] transition-transform duration-200 ease-out"
              style={{ width: "calc((100% - 6px) / 6)", transform: `translateX(${ALL_RANGES.findIndex((r) => r.key === range) * 100}%)` }}
            />
            {ALL_RANGES.map((r) => {
              const available = REAL_RANGES.some((ar) => ar.key === r.key);
              return (
                <button
                  key={r.key}
                  type="button"
                  disabled={!available}
                  title={available ? undefined : "Daily history isn't tracked yet"}
                  onClick={() => setRange(r.key)}
                  className={cn(
                    "relative z-[1] h-7 rounded-md text-[12px] font-medium transition-colors",
                    range === r.key ? "font-semibold text-[#F8FAFC]" : "text-[#64748B]",
                    !available && "cursor-not-allowed opacity-35",
                    available && range !== r.key && "hover:text-[#CBD5E1]"
                  )}
                >
                  {r.label}
                </button>
              );
            })}
          </div>
        </div>
      </div>

      {/* Error banner — inline only, never alert()/confirm() */}
      {error && (
        <div role="alert" className="mx-5 mt-4 rounded-xl border border-[#F43F5E]/30 bg-[#F43F5E]/10 px-4 py-3 text-xs text-[#FDA4AF] sm:mx-6">
          {error}
        </div>
      )}

      {/* Axis context labels */}
      <div className="flex items-center justify-between px-5 pb-1 pt-4 text-[10px] font-medium uppercase tracking-[0.08em] text-[#64748B] sm:px-6">
        <span className="flex items-center gap-1"><MessageSquare className="size-3" /> Messages</span>
        <span className="flex items-center gap-1"><Mic className="size-3" /> Voice Active</span>
      </div>

      {/* Chart canvas */}
      <div className="px-3 pb-4 sm:px-5">
        <div className="relative h-[290px] w-full sm:h-[340px]">
          {loading && !dataset ? (
            <div className="flex h-full items-center justify-center text-xs text-[#64748B]">Loading real activity…</div>
          ) : !dataset ? (
            <div className="flex h-full items-center justify-center text-xs text-[#64748B]">No activity data available.</div>
          ) : (
            <canvas ref={canvasRef} aria-label="Active Hours dual-axis chart" />
          )}
        </div>
      </div>

      {/* Summary strip */}
      <div className="grid grid-cols-2 border-t border-[#1E2226]/80 bg-[#08090B]/60 lg:grid-cols-4">
        <div className="border-b border-r border-[#1E2226]/70 px-5 py-3.5 lg:border-b-0">
          <div className="text-[10px] font-medium uppercase tracking-[0.08em] text-[#64748B]">Peak Time</div>
          <div className="mt-1 text-sm font-semibold tabular-nums text-[#F8FAFC]">{dataset?.peakTime ?? "—"}</div>
        </div>
        <div className="border-b border-[#1E2226]/70 px-5 py-3.5 lg:border-b-0 lg:border-r">
          <div className="text-[10px] font-medium uppercase tracking-[0.08em] text-[#64748B]">Total Messages</div>
          <div className="mt-1 text-sm font-semibold tabular-nums text-[#F8FAFC]">{dataset ? dataset.totalMsgs.toLocaleString() : "—"}</div>
        </div>
        <div className="border-r border-[#1E2226]/70 px-5 py-3.5">
          <div className="text-[10px] font-medium uppercase tracking-[0.08em] text-[#64748B]">Peak VC Active</div>
          <div className="mt-1 text-sm font-semibold tabular-nums text-[#10B981]">{dataset ? `${dataset.peakVc.toLocaleString()} active` : "—"}</div>
        </div>
        <div className="px-5 py-3.5">
          <div className="text-[10px] font-medium uppercase tracking-[0.08em] text-[#64748B]">Growth Trend</div>
          <div className={cn("mt-1 text-sm font-semibold tabular-nums", dataset?.trend == null ? "text-[#64748B]" : "text-[#10B981]")}>
            {dataset?.trend == null ? "—" : `${dataset.trend >= 0 ? "+" : ""}${dataset.trend}%`}
          </div>
        </div>
      </div>

      {/* Footer */}
      <div className="flex flex-wrap items-center justify-between gap-3 border-t border-[#1E2226]/80 px-5 py-3 text-[11px] text-[#64748B] sm:px-6">
        <div className="flex items-center gap-2">
          <span className="size-1.5 animate-pulse rounded-full bg-[#10B981]" />
          <span className="tabular-nums">{lastUpdated ? `Synced at ${lastUpdated}` : "Syncing…"}</span>
        </div>
        <button
          type="button"
          onClick={handleRefresh}
          disabled={refreshing}
          className="inline-flex items-center gap-2 rounded-lg border border-[#1E2226] bg-[#111317] px-3.5 py-1.5 text-[11px] font-medium text-[#E2E8F0] transition-colors hover:border-[#2C3238] disabled:opacity-60"
        >
          <RefreshCw className={cn("size-3.5 text-[#94A3B8]", refreshing && "animate-spin")} />
          Refresh data
        </button>
      </div>
    </Card>
  );
});

/** Subtle vertical dashed crosshair drawn on hover, same as the reference design. */
const crosshairPlugin: Plugin<"line"> = {
  id: "verticalCrosshair",
  afterDatasetsDraw(chart) {
    const active = chart.tooltip?.getActiveElements();
    if (!active || !active.length) return;
    const x = active[0].element.x;
    const { top, bottom } = chart.chartArea;
    const c = chart.ctx;
    c.save();
    c.beginPath();
    c.setLineDash([4, 4]);
    c.moveTo(x, top);
    c.lineTo(x, bottom);
    c.lineWidth = 1;
    c.strokeStyle = "rgba(255,255,255,0.16)";
    c.stroke();
    c.restore();
  },
};
