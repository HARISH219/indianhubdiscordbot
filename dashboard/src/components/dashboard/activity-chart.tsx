"use client";

import * as React from "react";
import { motion } from "framer-motion";

const VIEW_W = 300;
const VIEW_H = 120;
const PAD_Y = 10;

interface Point {
  x: number;
  y: number;
}

/** Catmull-Rom -> cubic Bezier conversion for a smooth, monotone-looking curve
 * through every data point, with no dependency on a charting library. */
function smoothPath(points: Point[]): string {
  if (points.length === 0) return "";
  if (points.length === 1) return `M ${points[0].x},${points[0].y}`;

  let d = `M ${points[0].x},${points[0].y}`;
  for (let i = 0; i < points.length - 1; i += 1) {
    const p0 = points[i - 1] ?? points[i];
    const p1 = points[i];
    const p2 = points[i + 1];
    const p3 = points[i + 2] ?? p2;

    const cp1x = p1.x + (p2.x - p0.x) / 6;
    const cp1y = p1.y + (p2.y - p0.y) / 6;
    const cp2x = p2.x - (p3.x - p1.x) / 6;
    const cp2y = p2.y - (p3.y - p1.y) / 6;

    d += ` C ${cp1x},${cp1y} ${cp2x},${cp2y} ${p2.x},${p2.y}`;
  }
  return d;
}

/** Smooth line + gradient-fill area chart for the overview's activity trend.
 * No external charting lib — a hand-rolled SVG curve keeps this dependency-free. */
export function ActivityChart({ data }: { data: number[] }) {
  const svgRef = React.useRef<SVGSVGElement>(null);
  const [hovered, setHovered] = React.useState<number | null>(null);

  const max = Math.max(...data, 1);
  const points = React.useMemo<Point[]>(
    () =>
      data.map((v, i) => ({
        x: data.length > 1 ? (i / (data.length - 1)) * VIEW_W : VIEW_W / 2,
        y: VIEW_H - PAD_Y - (v / max) * (VIEW_H - PAD_Y * 2),
      })),
    [data, max]
  );

  const linePath = React.useMemo(() => smoothPath(points), [points]);
  const areaPath = points.length
    ? `${linePath} L ${points[points.length - 1].x},${VIEW_H} L ${points[0].x},${VIEW_H} Z`
    : "";

  const gridLines = [0.25, 0.5, 0.75];

  function handleMove(e: React.MouseEvent<SVGSVGElement>) {
    const svg = svgRef.current;
    if (!svg || data.length === 0) return;
    const rect = svg.getBoundingClientRect();
    const ratio = (e.clientX - rect.left) / rect.width;
    const index = Math.min(data.length - 1, Math.max(0, Math.round(ratio * (data.length - 1))));
    setHovered(index);
  }

  const active = hovered !== null ? points[hovered] : null;

  return (
    <div className="relative h-40 w-full">
      <svg
        ref={svgRef}
        viewBox={`0 0 ${VIEW_W} ${VIEW_H}`}
        preserveAspectRatio="none"
        className="h-full w-full"
        onMouseMove={handleMove}
        onMouseLeave={() => setHovered(null)}
      >
        <defs>
          <linearGradient id="activity-fill" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor="hsl(var(--success))" stopOpacity="0.22" />
            <stop offset="100%" stopColor="hsl(var(--success))" stopOpacity="0" />
          </linearGradient>
        </defs>

        {/* Horizontal-only hairline gridlines. */}
        {gridLines.map((fraction) => (
          <line
            key={fraction}
            x1={0}
            x2={VIEW_W}
            y1={VIEW_H * fraction}
            y2={VIEW_H * fraction}
            stroke="rgba(255,255,255,0.05)"
            strokeWidth={1}
          />
        ))}

        {areaPath && (
          <motion.path
            d={areaPath}
            fill="url(#activity-fill)"
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            transition={{ duration: 0.4 }}
          />
        )}

        {linePath && (
          <motion.path
            d={linePath}
            fill="none"
            stroke="hsl(var(--success))"
            strokeWidth={2}
            strokeLinecap="round"
            initial={{ pathLength: 0 }}
            animate={{ pathLength: 1 }}
            transition={{ duration: 0.6, ease: "easeOut" }}
          />
        )}

        {active && (
          <>
            <line
              x1={active.x}
              x2={active.x}
              y1={0}
              y2={VIEW_H}
              stroke="rgba(255,255,255,0.12)"
              strokeWidth={1}
              strokeDasharray="2 2"
            />
            <circle cx={active.x} cy={active.y} r={3} fill="hsl(var(--success))" stroke="#050506" strokeWidth={1.5} />
          </>
        )}
      </svg>

      {active && hovered !== null && (
        <div
          className="pointer-events-none absolute -top-2 flex -translate-x-1/2 -translate-y-full flex-col items-center"
          style={{ left: `${(active.x / VIEW_W) * 100}%` }}
        >
          <span className="rounded-md border border-border bg-popover px-2 py-1 text-xs font-semibold tabular-nums text-snow shadow-glow-sm">
            {data[hovered]}
          </span>
        </div>
      )}
    </div>
  );
}
