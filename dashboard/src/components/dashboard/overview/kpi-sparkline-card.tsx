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
  type ScriptableContext,
} from "chart.js";
import { Card } from "@/components/ui/card";
import { cn } from "@/lib/utils";

Chart.register(LineController, LineElement, PointElement, LinearScale, CategoryScale, Filler);

function verticalGradient(ctx: CanvasRenderingContext2D, area: { top: number; bottom: number }, top: string, bottom: string) {
  const gradient = ctx.createLinearGradient(0, area.top, 0, area.bottom);
  gradient.addColorStop(0, top);
  gradient.addColorStop(1, bottom);
  return gradient;
}

/**
 * Shared by every scriptable `backgroundColor` callback in the overview
 * charts. Chart.js calls these on every animation frame and every hover
 * redraw — without this cache that's a fresh canvas gradient allocation
 * that often. Keyed on the chart area's pixel bounds + the fill color, so
 * it only rebuilds on an actual resize or a real color change (e.g. a
 * trend flipping from positive to negative).
 */
function cachedGradient(
  context: ScriptableContext<"line">,
  cacheRef: React.MutableRefObject<{ key: string; gradient: CanvasGradient } | null>,
  topColor: string
): CanvasGradient | string {
  const { chart } = context;
  const area = chart.chartArea;
  if (!area) return topColor;
  const key = `${Math.round(area.top)}:${Math.round(area.bottom)}:${topColor}`;
  const cached = cacheRef.current;
  if (cached && cached.key === key) return cached.gradient;
  const gradient = verticalGradient(chart.ctx, area, topColor, "rgba(0,0,0,0)");
  cacheRef.current = { key, gradient };
  return gradient;
}

export interface KpiSparklineCardProps {
  label: string;
  value: string;
  subLabel: string;
  rangeTag: string;
  /** null means no real trend exists for this metric yet — shows a neutral "—" badge, never a fabricated number. */
  trendPct: number | null;
  /** null means no historical series exists yet — renders a flat neutral line instead of inventing a shape. */
  data: number[] | null;
  icon: React.ReactNode;
}

export const KpiSparklineCard = React.memo(function KpiSparklineCard({
  label,
  value,
  subLabel,
  rangeTag,
  trendPct,
  data,
  icon,
}: KpiSparklineCardProps) {
  const canvasRef = React.useRef<HTMLCanvasElement>(null);
  const chartRef = React.useRef<Chart | null>(null);
  // Chart.js re-invokes a scriptable `backgroundColor` callback on every
  // animation frame AND on every redraw the chart does for any reason — the
  // gradient was being rebuilt dozens of times a second during the mount
  // animation alone. Cache it, keyed on the chart area + color, and only
  // call ctx.createLinearGradient() again when either actually changes
  // (a real resize, or the trend direction flipping the color).
  const gradientCache = React.useRef<{ key: string; gradient: CanvasGradient } | null>(null);

  const hasTrend = trendPct !== null;
  const positive = hasTrend ? trendPct >= 0 : true;
  const color = !hasTrend ? "#64748B" : positive ? "#10B981" : "#F43F5E";
  const fillTop = !hasTrend ? "rgba(100, 116, 139, 0.18)" : positive ? "rgba(16, 185, 129, 0.24)" : "rgba(244, 63, 94, 0.24)";

  // A flat neutral series (all points equal) when there's genuinely no history —
  // an honest "nothing to show" shape, never an invented trend line.
  const series = data && data.length > 1 ? data : [1, 1];

  React.useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;

    if (!chartRef.current) {
      chartRef.current = new Chart(ctx, {
        type: "line",
        data: {
          labels: series.map((_, i) => i),
          datasets: [
            {
              data: series,
              borderColor: color,
              borderWidth: 1.75,
              fill: true,
              tension: 0.5,
              cubicInterpolationMode: "monotone",
              borderCapStyle: "round",
              borderJoinStyle: "round",
              pointRadius: 0,
              backgroundColor: (context) => cachedGradient(context, gradientCache, fillTop),
            },
          ],
        },
        options: {
          responsive: true,
          maintainAspectRatio: false,
          animation: { duration: 280, easing: "easeOutQuart" },
          plugins: { legend: { display: false }, tooltip: { enabled: false } },
          scales: { x: { display: false }, y: { display: false } },
        },
      });
    } else {
      const ch = chartRef.current;
      ch.data.labels = series.map((_, i) => i);
      ch.data.datasets[0].data = series;
      (ch.data.datasets[0] as { borderColor: string }).borderColor = color;
      ch.data.datasets[0].backgroundColor = (context: ScriptableContext<"line">) =>
        cachedGradient(context, gradientCache, fillTop);
      // A data refresh is not the initial mount — replaying the entrance
      // animation on every Refresh-button click or background revalidation
      // would fight the user's eye instead of just updating the number.
      ch.update("none");
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [JSON.stringify(series), color]);

  React.useEffect(() => {
    return () => {
      chartRef.current?.destroy();
      chartRef.current = null;
    };
  }, []);

  return (
    <Card className="relative overflow-hidden border-[#1E2226] bg-[#0B0C0E]/95 p-4">
      <div className="mb-2.5 flex items-center justify-between gap-2">
        <span className="flex items-center gap-1.5 text-[11px] font-medium text-[#94A3B8]">
          {icon} {label}
        </span>
        <span
          className={cn(
            "inline-flex items-center gap-1 rounded px-1.5 py-0.5 text-[10px] font-semibold tabular-nums",
            !hasTrend
              ? "border border-[#64748B]/25 bg-[#64748B]/10 text-[#64748B]"
              : positive
                ? "border border-[#10B981]/25 bg-[#10B981]/10 text-[#10B981]"
                : "border border-[#F43F5E]/25 bg-[#F43F5E]/10 text-[#F43F5E]"
          )}
        >
          {hasTrend ? `${trendPct >= 0 ? "+" : ""}${trendPct}%` : "—"}
        </span>
      </div>
      <div className="flex items-end justify-between gap-2">
        <div className="min-w-0">
          <div className="pointer-events-none select-none text-[20px] font-semibold leading-none tracking-[-0.02em] tabular-nums text-[#F8FAFC]">
            {value}
          </div>
          <div className="mt-1.5 flex items-center gap-1.5 text-[10px] text-[#64748B]">
            <span className="rounded border border-[#1E2226] bg-[#111317] px-1 py-px text-[9px] font-semibold text-zinc-300">
              {rangeTag}
            </span>
            <span className="truncate">{subLabel}</span>
          </div>
        </div>
        <div className="h-[40px] w-[84px] shrink-0 sm:w-[88px]">
          <canvas ref={canvasRef} role="img" aria-label={`${label} trend`} />
        </div>
      </div>
    </Card>
  );
});
